//! The app's bridge: the chess.* command table and the SDK commands it
//! grants, the chunked transfer every file command uses, the issued-path
//! trust model (drops and OS-opened files), the appdata store and the
//! packaged self-test. Moved verbatim out of main.zig (v8-2-plan F2).

const std = @import("std");
const builtin = @import("builtin");
const native_sdk = @import("native_sdk");

const automation_build = @import("runner").automation_build;
const openPgn = @import("dialogs.zig").openPgn;
const saveText = @import("dialogs.zig").saveText;
const jsonAppendName = @import("dialogs.zig").jsonAppendName;
const App = @import("main.zig").App;
const setMenuLanguage = @import("menus.zig").setMenuLanguage;
const setChrome = @import("chrome.zig").setChrome;
const haptic = @import("chrome.zig").haptic;
const checkUpdate = @import("sync.zig").checkUpdate;
const fetchGames = @import("sync.zig").fetchGames;
const fetchProgress = @import("sync.zig").fetchProgress;
const fetchedPart = @import("sync.zig").fetchedPart;
const syncBase = @import("sync.zig").syncBase;

/// The SDK's own bridge commands this page calls (host.js: `zero.dialogs.*`,
/// `zero.os.*`, `zero.clipboard.*`, `zero.platform.supports`).
///
/// Since SDK 0.8 these are refused unless the app hands the runtime an
/// explicit builtin-bridge policy: `allowsBuiltinBridgeCommand` gives the
/// dialog / os / clipboard families no implicit permission, so with the
/// default empty policy every one of them answered `permission_denied` — and
/// host.js, which reads a rejection as "this build has no dialogs", took the
/// browser path. 5.0.0 moved the pin from 0.7.1 to 0.8.1 and shipped two
/// versions in which no native file dialog, native confirm, notification,
/// recent-documents entry or clipboard write ever happened. The 2026-09-06
/// walkthrough of 5.2.0 caught it (docs/manual-check.md).
///
/// scripts/manifest-check.mjs holds this list to host.js: every `zero.X.Y`
/// the page calls has to be granted here, and nothing is granted that the
/// page does not call.
///
/// v8-1-plan N2: the file dialogs, and the reveal after a save, are no longer
/// the page's to call. chess.openPgn / chess.saveText open them here, on the
/// native side, so the path the player picked never reaches the page —
/// `native-sdk.dialog.openFile`, `.saveFile` and `native-sdk.os.revealPath`
/// are not granted any more.
pub const BUILTIN_COMMANDS = [_][]const u8{
    "native-sdk.platform.supports",
    "native-sdk.dialog.showMessage",
    "native-sdk.os.addRecentDocument",
    "native-sdk.os.clearRecentDocuments",
    "native-sdk.os.showNotification",
    "native-sdk.clipboard.readText",
    "native-sdk.clipboard.writeText",
};

/// The exact function-pointer type the SDK's BridgeHandler carries, so the
/// table below cannot drift from it.
const InvokeFn = @FieldType(native_sdk.BridgeHandler, "invoke_fn");
/// v8-1-plan N1: the SDK's asynchronous handler (bridge.AsyncHandler, SDK
/// 0.10.1 src/bridge/root.zig) — it is handed an AsyncResponder instead of an
/// output buffer, and answers whenever it likes.
const AsyncInvokeFn = @FieldType(native_sdk.bridge.AsyncHandler, "invoke_fn");

/// Exactly one of the two is set (a test below holds that).
const AppCommand = struct {
    name: []const u8,
    invoke_fn: ?InvokeFn = null,
    async_fn: ?AsyncInvokeFn = null,
};

/// The app's own bridge commands (host.js: `zero.invoke("chess.X", …)`).
///
/// One table feeds both the handler registry and the per-command origin
/// policy, so a command can never be registered without a policy (which the
/// SDK answers with permission_denied) or the other way round.
/// scripts/manifest-check.mjs (section 6) holds this list to host.js the same
/// way BUILTIN_COMMANDS is held: every `chess.X` the page invokes is here, and
/// nothing is here the page never invokes.
///
/// chess.issuePath is gone (v8-1-plan N2): it let the page ask the native side
/// to trust a path the page named — the widest door from the page to the file
/// system — and since the dialogs run here nothing needs it. It is not kept
/// "for older pages" either: the page is always the frontend bundled into
/// this same binary, so no older page can reach this shell.
///
/// v8-1-plan N1: chess.checkUpdate and chess.fetchGames are asynchronous —
/// the network runs on a thread of its own and the answer comes back through
/// the loop (see "async bridge" in sync.zig), so the page's Promise is unchanged
/// while the shell's thread stays free. chess.fetchProgress is how the sync
/// dialog reads 已取到 k 局 meanwhile.
pub const APP_COMMANDS = [_]AppCommand{
    .{ .name = "chess.readTextFile", .invoke_fn = readTextFile },
    .{ .name = "chess.takeOpenFiles", .invoke_fn = takeOpenFiles },
    .{ .name = "chess.openPgn", .invoke_fn = openPgn },
    .{ .name = "chess.saveText", .invoke_fn = saveText },
    .{ .name = "chess.appdataRead", .invoke_fn = appdataRead },
    .{ .name = "chess.appdataWrite", .invoke_fn = appdataWrite },
    .{ .name = "chess.appdataPath", .invoke_fn = appdataPath },
    .{ .name = "chess.setMenuLanguage", .invoke_fn = setMenuLanguage },
    // 11.0 W: the window's appearance from the theme; answers whether the
    // Mac's inset window shell is on (chrome.zig, src/native/mac_chrome.m)
    .{ .name = "chess.setChrome", .invoke_fn = setChrome },
    // 12.0 N: a light trackpad tap for a piece dropped by dragging (macOS)
    .{ .name = "chess.haptic", .invoke_fn = haptic },
    .{ .name = "chess.checkUpdate", .async_fn = checkUpdate },
    .{ .name = "chess.fetchGames", .async_fn = fetchGames },
    .{ .name = "chess.fetchProgress", .invoke_fn = fetchProgress },
    // 12.0 R: a sync answer too big for one frame, read in parts (sync.zig)
    .{ .name = "chess.fetchedPart", .invoke_fn = fetchedPart },
    .{ .name = "chess.selftestMode", .invoke_fn = selftestMode },
    .{ .name = "chess.selftestReport", .invoke_fn = selftestReport },
    // 26.0 H: the screenshot handshake between the page and the automation driver
    .{ .name = "chess.selftestAck", .invoke_fn = selftestAck },
};

/// The platform path separator, as the strings this file builds need it.
pub const SEP: []const u8 = if (builtin.os.tag == .windows) "\\" else "/";

/// Q1.1 / v8-0-plan F3 — the per-key store: `<appdata>/profile/<key>.json`,
/// one file per profile key plus the page's manifest. 9.0 starts its profile
/// over in a folder of its own.
pub const STORE_DIR = "profile";
/// The sidecars the atomic write leaves next to a data file.
const TMP_SUFFIX = ".tmp";
const BAK_SUFFIX = ".bak";
/// Q1.6 — the UI language the page last chose, read once at launch to pick
/// the menu set (see setMenuLanguage for why it is a file and not a call).
pub const LANG_FILE = "lang";

// -------------------------------------------------------------- drop:files
//
// v8-0-plan F3 (§6). The SDK hands a drop to the app as Event.files_dropped
// BEFORE it emits "drop:files" to the page (runtime flow.zig: dispatchEvent,
// then emitFileDropEvent), so the paths are issued here, on the native side's
// own word, never on the page's. They get the pathAllowed rule — a drop is
// the player's choice, but no wider than a dialog's. The file dialogs run
// here too since v8-1-plan N2 (chess.openPgn / chess.saveText, with the
// Runtime runner.zig hands over), and chess.issuePath, the page's old way of
// asking for either, is gone.
//
// Probed by name at comptime like OPEN_FILE_VARIANTS: an SDK without the
// variant compiles this to nothing, and a drop is then simply not issued.
pub fn issueDroppedPaths(self: *App, event: native_sdk.Event) void {
    if (comptime @hasField(native_sdk.Event, "files_dropped")) {
        if (event == .files_dropped) {
            const drop = event.files_dropped;
            if (comptime @hasField(@TypeOf(drop), "paths")) {
                const policy = self.pathPolicy();
                for (drop.paths) |item| {
                    if (openFilePathOf(item)) |p| {
                        if (pathAllowed(policy, p)) self.issued.add(p);
                    }
                }
            }
        }
    }
}

/// One path out of whatever element type a drop payload carries.
fn openFilePathOf(item: anytype) ?[]const u8 {
    const T = @TypeOf(item);
    if (comptime @typeInfo(T) == .pointer) {
        const s: []const u8 = item;
        return s;
    }
    if (comptime @typeInfo(T) == .@"struct" and @hasField(T, "path")) {
        const s: []const u8 = item.path;
        return s;
    }
    return null;
}

// ------------------------------------------------------- opened documents
//
// 24.0 (review-23.0 §2.1 P1): a .pgn the OS opens with this app. Through 23.0
// this was `forwardOpenFiles`, probing the SDK's Event union for an
// "open_files" variant — SDK 0.10.1 and 0.11.1 have none (platform/types.zig
// Event: files_dropped only), so it compiled to nothing; main.zig never read
// the command line Windows hands the exe ("%1", scripts/register-pgn.reg);
// and no page code subscribed to the event anyway. A double-clicked .pgn had
// never opened.
//
// Now the native side keeps the paths it was asked to open — Windows: the
// launch arguments (main.zig noteLaunchArgs); macOS: the kAEOpenDocuments
// Apple Event, which src/native/mac_chrome.m answers itself (the SDK's host
// does not) — and the page takes them with chess.takeOpenFiles, at launch and
// whenever the window comes back to the front (host.js onOpenFiles). Taken
// paths are issued; a taken path is gone from the list.
//
// The rule is not the drop rule (pathAllowed): an OS open is the user's own
// request, and the drop rule's home-or-removable test refused iCloud Drive,
// Mail attachments, C:\chess and a zip opened in Explorer (%TEMP%). It is
// narrower in a different way: a .pgn file, absolute, with no `.`/`..` or dot
// component — which is all the file association can name.
pub const PENDING_OPEN_MAX = 8;

pub const PendingOpen = struct {
    paths: [PENDING_OPEN_MAX][ISSUED_PATH_MAX]u8 = undefined,
    lens: [PENDING_OPEN_MAX]usize = [_]usize{0} ** PENDING_OPEN_MAX,
    count: usize = 0,
    /// 30.0: chessboard: links (a URL the OS handed over, or the launch's
    /// --fen/--moves/… flags made into one, launchLink). Text for the page,
    /// never a file: nothing is issued for them.
    links: [PENDING_LINK_MAX][LINK_MAX]u8 = undefined,
    link_lens: [PENDING_LINK_MAX]usize = [_]usize{0} ** PENDING_LINK_MAX,
    link_count: usize = 0,

    /// Kept when it is a .pgn this rule allows, or a link linkAllowed
    /// passes, and there is room; the rest are dropped.
    pub fn add(self: *PendingOpen, windows: bool, path: []const u8) void {
        if (isLink(path)) return self.addLink(path);
        if (self.count >= PENDING_OPEN_MAX or !openPathAllowed(windows, path)) return;
        @memcpy(self.paths[self.count][0..path.len], path);
        self.lens[self.count] = path.len;
        self.count += 1;
    }

    pub fn addLink(self: *PendingOpen, link: []const u8) void {
        if (self.link_count >= PENDING_LINK_MAX or !linkAllowed(link)) return;
        @memcpy(self.links[self.link_count][0..link.len], link);
        self.link_lens[self.link_count] = link.len;
        self.link_count += 1;
    }
};

pub const PENDING_LINK_MAX = 4;
/// 31.0 (P2): room for what deeplink.js lets a link ask for — 600 moves
/// (MOVES_MAX), each up to 7 characters and a separator, percent-encoded
/// (`%20` and `%2B` triple a character), and a FEN. 2048 bytes held about
/// 150 of them: a longer `--moves=` was dropped without a word. Kept in step
/// with deeplink.js LINK_MAX (scripts/test-deeplink.mjs reads both).
pub const LINK_MAX = 8192;
const LINK_SCHEME = "chessboard:";

/// Whether `s` names a link rather than a file (the scheme, any case).
pub fn isLink(s: []const u8) bool {
    return std.ascii.startsWithIgnoreCase(s, LINK_SCHEME);
}

/// 30.0: a link the page may be handed — the scheme, a length that fits,
/// and printable ASCII only (a URL arrives percent-encoded; anything else
/// is not one the OS or launchLink wrote). What it asks for is checked by
/// the page (deeplink.js), which plays every move before it shows one.
pub fn linkAllowed(s: []const u8) bool {
    if (s.len <= LINK_SCHEME.len or s.len > LINK_MAX or !isLink(s)) return false;
    for (s) |c| if (c <= 0x20 or c >= 0x7f) return false;
    return true;
}

/// The launch flags a link is made of, in the order they are written.
pub const LINK_FLAGS = [_][]const u8{ "fen", "moves", "ply", "arrows", "view" };

/// 30.0: `--fen=… --moves=… --ply=… --arrows=… --view=…` into one
/// `chessboard://open?…` link, each value percent-encoded; null when the
/// arguments carry none of them (or the link would not fit `buf`).
/// `--pgn=<file>` is a document, not a link: launchPgnFlag.
pub fn launchLink(buf: []u8, args: []const []const u8) ?[]const u8 {
    var n: usize = 0;
    const head = "chessboard://open";
    if (buf.len < head.len) return null;
    @memcpy(buf[0..head.len], head);
    n = head.len;
    var any = false;
    for (args) |arg| {
        for (LINK_FLAGS) |name| {
            if (arg.len < name.len + 3 or !std.mem.startsWith(u8, arg, "--") or
                !std.mem.eql(u8, arg[2..][0..name.len], name) or arg[2 + name.len] != '=') continue;
            const val = arg[name.len + 3 ..];
            if (val.len == 0) continue;
            if (!jsonAppend(buf, &n, if (any) "&" else "?") or !jsonAppend(buf, &n, name) or !jsonAppend(buf, &n, "=")) return null;
            for (val) |c| {
                const plain = std.ascii.isAlphanumeric(c) or c == '-' or c == '_' or c == '.' or c == '~' or c == '/';
                if (plain) {
                    if (!jsonAppend(buf, &n, &.{c})) return null;
                } else {
                    const hex = "0123456789ABCDEF";
                    if (!jsonAppend(buf, &n, &.{ '%', hex[c >> 4], hex[c & 15] })) return null;
                }
            }
            any = true;
        }
    }
    if (!any or n > LINK_MAX) return null;
    return buf[0..n];
}

/// 31.0: does any argument carry one of the link flags (with a value)?
/// launchLink's null is then "did not fit", which is said, not swallowed.
pub fn hasLinkFlag(args: []const []const u8) bool {
    for (args) |arg| for (LINK_FLAGS) |name| {
        if (arg.len > name.len + 3 and std.mem.startsWith(u8, arg, "--") and
            std.mem.eql(u8, arg[2..][0..name.len], name) and arg[2 + name.len] == '=') return true;
    };
    return false;
}

/// `--pgn=<file>`: the file, as a bare argument would name it; else null.
pub fn launchPgnFlag(arg: []const u8) ?[]const u8 {
    const flag = "--pgn=";
    if (!std.mem.startsWith(u8, arg, flag) or arg.len == flag.len) return null;
    return arg[flag.len..];
}

/// Whether an OS-opened path may be handed to the page (see above).
pub fn openPathAllowed(windows: bool, path: []const u8) bool {
    if (path.len < 5 or path.len > ISSUED_PATH_MAX) return false;
    // 31.0 (P3): no control character either — a CR or LF in a path is a
    // second line in the open queue (main.zig takeQueueLines), a NUL ends it early
    for (path) |c| if (c < 0x20 or c == 0x7f) return false;
    if (!std.ascii.endsWithIgnoreCase(path, ".pgn")) return false;
    if (windows) {
        const drive = path.len >= 3 and std.ascii.isAlphabetic(path[0]) and path[1] == ':' and isSep(path[2], true);
        const unc = path.len >= 3 and isSep(path[0], true) and isSep(path[1], true) and path[2] != '?' and path[2] != '.';
        if (!drive and !unc) return false;
        // 25.1 (review-25.0 §2): no colon past the drive's — C:\x\a.txt:s.pgn
        // names an alternate data stream of a.txt, not a .pgn
        if (std.mem.indexOfScalarPos(u8, path, 2, ':') != null) return false;
    } else if (path[0] != '/') return false;
    const seps: []const u8 = if (windows) "/\\" else "/";
    var it = std.mem.splitAny(u8, path, seps);
    var first = true;
    while (it.next()) |comp| {
        if (comp.len == 0) continue;
        if (comp[0] == '.') return false;
        if (windows) {
            // 25.0 (review-24.0 P8): a share is a file server, not a WebDAV
            // URL in disguise (\\host@SSL\DavWWWRoot\…), and no component
            // is a legacy device name (C:\x\CON.pgn opens the console)
            if (first and std.mem.indexOfScalar(u8, comp, '@') != null) return false;
            if (isDeviceName(comp)) return false;
        }
        first = false;
    }
    return true;
}

/// CON, PRN, AUX, NUL, COM1–COM9, LPT1–LPT9 — with any extension, any case.
fn isDeviceName(comp: []const u8) bool {
    const stem = comp[0 .. std.mem.indexOfScalar(u8, comp, '.') orelse comp.len];
    const trimmed = std.mem.trimEnd(u8, stem, " ");
    for ([_][]const u8{ "CON", "PRN", "AUX", "NUL" }) |n| {
        if (std.ascii.eqlIgnoreCase(trimmed, n)) return true;
    }
    if (trimmed.len == 4 and (std.ascii.startsWithIgnoreCase(trimmed, "COM") or std.ascii.startsWithIgnoreCase(trimmed, "LPT")) and trimmed[3] >= '1' and trimmed[3] <= '9') return true;
    return false;
}

extern fn chess_mac_take_open_path(buf: [*]u8, cap: c_int) c_int;

/// chess.takeOpenFiles: the documents the OS asked this app to open since the
/// last call, issued, as {"paths":[…]}; [] when there are none.
fn takeOpenFiles(context: *anyopaque, invocation: native_sdk.bridge.Invocation, output: []u8) anyerror![]const u8 {
    const self: *App = @ptrCast(@alignCast(context));
    _ = invocation;
    if (comptime @import("runner").win_shell) self.takeOpenQueue();
    if (comptime @import("runner").mac_shell) {
        var buf: [ISSUED_PATH_MAX]u8 = undefined;
        while (true) {
            const got = chess_mac_take_open_path(&buf, @intCast(buf.len));
            if (got == 0) break;
            if (got > 0) self.pending_open.add(false, buf[0..@intCast(got)]);
        }
    }
    // v25.4 (review-25.3 §1): the list is emptied before anything can fail.
    // Through 25.3 a path the old escaper (jsonAppendString) refused — any
    // control byte but \t\r\n — failed the call after its paths were issued
    // and before the reset, so every later take failed on the same path and
    // no document opened again until a relaunch. Names go through
    // jsonAppendName now (control bytes escaped, stray bytes as U+FFFD); one
    // that still does not fit is dropped alone, never the whole answer.
    const count = self.pending_open.count;
    self.pending_open.count = 0;
    const link_count = self.pending_open.link_count;
    self.pending_open.link_count = 0;
    const room = output[0 .. output.len -| 2]; // "]}"
    var n: usize = 0;
    if (!jsonAppend(room, &n, "{\"paths\":[")) return error.HandlerFailed;
    var written: usize = 0;
    for (0..count) |i| {
        const p = self.pending_open.paths[i][0..self.pending_open.lens[i]];
        const mark = n;
        if ((written > 0 and !jsonAppend(room, &n, ",")) or !jsonAppendName(room, &n, p)) {
            n = mark;
            continue;
        }
        self.issued.add(p);
        written += 1;
    }
    // 30.0: and the links, as text (linkAllowed: printable ASCII, no quote
    // to escape is possible but jsonAppendName escapes all the same)
    if (!jsonAppend(room, &n, "],\"links\":[")) return error.HandlerFailed;
    var links: usize = 0;
    for (0..link_count) |i| {
        const l = self.pending_open.links[i][0..self.pending_open.link_lens[i]];
        const mark = n;
        if ((links > 0 and !jsonAppend(room, &n, ",")) or !jsonAppendName(room, &n, l)) {
            n = mark;
            continue;
        }
        links += 1;
    }
    if (!jsonAppend(output, &n, "]}")) return error.HandlerFailed;
    return output[0..n];
}

pub fn jsonAppend(buf: []u8, n: *usize, s: []const u8) bool {
    if (n.* + s.len > buf.len) return false;
    @memcpy(buf[n.*..][0..s.len], s);
    n.* += s.len;
    return true;
}

// ------------------------------------------------ chunked transfer (v8-0-plan F3)
//
// Sizes for the file and appdata handlers, at file scope so the tests below
// can check the arithmetic between them.
//
// Before v8-0-plan F3 a file crossed the bridge in one frame: readTextFile refused past
// 256 KiB, writeTextFile past 384 KiB, and the appdata pair was nominally 8 MiB
// — but the SDK caps one bridge frame at 1 MiB each way (0.10.1:
// bridge.max_message_bytes for the request, max_result_bytes for what a
// handler may answer; both `1024 * 1024` in the SDK's src/bridge/root.zig,
// and the test below holds BRIDGE_FRAME_MAX to them. The SDK's bridge
// documentation says 16 KiB per frame; the source is what runs, so the
// source is what this cites — v8-1-plan §1.2, §5), so anything whose base64
// passed ~1 MiB never arrived at all. That is how "export all data" fell back
// to the clipboard and "import all data" was refused once a player had a few
// hundred games.
//
// Now a transfer is cut into pieces of CHUNK_BYTES, whose base64 plus the
// envelope fits a frame with room to spare. A read names an `offset` and is
// answered {b64, more}; a write sends {txn, total, offset, b64} pieces that
// are staged on the heap (Stages below) and written — atomically, for the
// appdata files — once the last is in. One piece with none of those fields is
// the pre-F3 shape and is still taken whole. FILE_MAX_BYTES bounds the
// whole transfer either way.
pub const BRIDGE_FRAME_MAX: usize = 1024 * 1024;
pub const CHUNK_BYTES: usize = 512 * 1024;
/// base64 of one full chunk, padding included: the most a write piece carries.
pub const WRITE_B64_MAX: usize = (CHUNK_BYTES + 2) / 3 * 4;
/// The largest file a read or a write carries, and the largest appdata file.
pub const FILE_MAX_BYTES: usize = 16 * 1024 * 1024;
/// M5 review P2-3: the largest file a player picked (an issued path) may be.
/// 导出全部数据 carries every library shard: an analysed 80-ply game is
/// ~2.6 KB of JSON, 10,000 of them (library.js MAX_GAMES) ~28 MB escaped into
/// the export, which 16 MiB stopped at ~5,500. Twice that with the other keys.
/// The appdata files stay at FILE_MAX_BYTES: a shard is 1/64 of the library.
pub const USER_FILE_MAX_BYTES: usize = 64 * 1024 * 1024;

/// The most a staged write toward `target` may total: an appdata file, or a
/// file the player picked.
pub fn stageLimit(target: []const u8) usize {
    return if (std.mem.startsWith(u8, target, "appdata:")) FILE_MAX_BYTES else USER_FILE_MAX_BYTES;
}
/// Chunked writes in flight at once. Two is the realistic most (a mirror
/// flush and an export, or two windows); a new one past the last evicts the
/// oldest, which then answers stage_lost and starts over (host.js).
pub const STAGE_SLOTS: usize = 4;
/// A transfer's name, as the page makes it: [A-Za-z0-9_-], at most this long.
const TXN_MAX: usize = 32;
/// A store key, as persist.js names them ("save", "panelOpen", "meta"…).
const STORE_KEY_MAX: usize = 32;

fn isJsonSpace(c: u8) bool {
    return c == ' ' or c == '\t' or c == '\n' or c == '\r';
}

/// Where the value of the top-level `"key":` starts, or null.
///
/// v25.4 (review-25.3 §1): a walk over the object rather than a search for
/// `"key"`. The search took the first match at any depth, so a nested object
/// listed earlier ({"author":{"html_url":…},"html_url":…} from GitHub, or a
/// page's {"meta":{"offset":0},"offset":9}) answered for the field, and what
/// a field said depended on the order the sender wrote them in. Strings are
/// skipped whole (escapes and all), so a value that spells a key is never
/// one; nested objects and arrays are skipped by depth. The first top-level
/// match wins. A payload that is not an object has no fields.
pub fn jsonFieldValue(payload: []const u8, key: []const u8) ?usize {
    var depth: usize = 0;
    // at depth 1, the next string is a key (just after `{` or `,`)
    var key_next = false;
    var i: usize = 0;
    while (i < payload.len) {
        const c = payload[i];
        if (c == '"') {
            const start = i + 1;
            i = start;
            while (i < payload.len and payload[i] != '"') : (i += 1) {
                if (payload[i] == '\\') i += 1;
            }
            if (i >= payload.len) return null;
            const name = payload[start..i];
            i += 1;
            if (depth == 1 and key_next) {
                key_next = false;
                while (i < payload.len and isJsonSpace(payload[i])) : (i += 1) {}
                if (i >= payload.len or payload[i] != ':') return null;
                i += 1;
                if (std.mem.eql(u8, name, key)) {
                    while (i < payload.len and isJsonSpace(payload[i])) : (i += 1) {}
                    return i;
                }
            }
            continue;
        }
        switch (c) {
            '{', '[' => {
                if (depth == 0 and c != '{') return null;
                depth += 1;
                key_next = depth == 1;
            },
            '}', ']' => {
                if (depth <= 1) return null;
                depth -= 1;
            },
            ',' => key_next = depth == 1,
            else => {},
        }
        i += 1;
    }
    return null;
}

/// A non-negative integer field, or null when it is absent or not one.
pub fn jsonUintField(payload: []const u8, key: []const u8) ?usize {
    const start = jsonFieldValue(payload, key) orelse return null;
    var i = start;
    while (i < payload.len and std.ascii.isDigit(payload[i])) : (i += 1) {}
    if (i == start or i - start > 12) return null;
    return std.fmt.parseInt(usize, payload[start..i], 10) catch null;
}

/// A boolean field, or null when it is absent or not one.
pub fn jsonBoolField(payload: []const u8, key: []const u8) ?bool {
    const start = jsonFieldValue(payload, key) orelse return null;
    const rest = payload[start..];
    if (std.mem.startsWith(u8, rest, "true")) return true;
    if (std.mem.startsWith(u8, rest, "false")) return false;
    return null;
}

/// 1..max characters of [A-Za-z0-9_-] — a transfer name or a store key.
pub fn tokenValid(s: []const u8, max: usize) bool {
    if (s.len == 0 or s.len > max) return false;
    for (s) |c| {
        if (!(std.ascii.isAlphanumeric(c) or c == '_' or c == '-')) return false;
    }
    return true;
}

/// A store key becomes a file name, so it is a plain token — no separator,
/// no dot, nothing to climb out of profile/ with — and not one of the device
/// names Windows reserves whatever the extension.
fn storeKeyValid(key: []const u8) bool {
    if (!tokenValid(key, STORE_KEY_MAX)) return false;
    for ([_][]const u8{ "con", "prn", "aux", "nul" }) |dev| {
        if (std.ascii.eqlIgnoreCase(key, dev)) return false;
    }
    if (key.len == 4 and (std.ascii.startsWithIgnoreCase(key, "com") or std.ascii.startsWithIgnoreCase(key, "lpt")) and std.ascii.isDigit(key[3])) return false;
    return true;
}

const StageError = error{ TooLarge, StageLost, BadChunk, OutOfMemory };

/// One chunked write, between its first piece and its last.
const Stage = struct {
    txn_buf: [TXN_MAX]u8 = undefined,
    txn_len: usize = 0,
    /// what the bytes become: an issued path, or "appdata:<key>"
    target_buf: [ISSUED_PATH_MAX]u8 = undefined,
    target_len: usize = 0,
    /// `total` bytes, heap; filled from the front, piece by piece
    data: []u8 = &.{},
    filled: usize = 0,

    pub fn busy(self: *const Stage) bool {
        return self.txn_len > 0;
    }
    fn txn(self: *const Stage) []const u8 {
        return self.txn_buf[0..self.txn_len];
    }
    fn target(self: *const Stage) []const u8 {
        return self.target_buf[0..self.target_len];
    }
    pub fn complete(self: *const Stage) bool {
        return self.busy() and self.filled == self.data.len;
    }
};

/// Where one piece's decoded bytes go.
const Claim = struct { stage: *Stage, dest: []u8 };

pub const Stages = struct {
    slots: [STAGE_SLOTS]Stage = [_]Stage{.{}} ** STAGE_SLOTS,
    next: usize = 0,

    fn release(self: *Stages, gpa: std.mem.Allocator, stage: *Stage) void {
        _ = self;
        if (stage.data.len > 0) gpa.free(stage.data);
        stage.* = .{};
    }

    pub fn releaseAll(self: *Stages, gpa: std.mem.Allocator) void {
        for (&self.slots) |*s| self.release(gpa, s);
    }

    /// A stage's bytes, handed over: the slot is idle again, and freeing
    /// them is the caller's. Nothing this table does later — an eviction
    /// included — can touch them.
    pub fn detach(self: *Stages, stage: *Stage) []u8 {
        _ = self;
        const bytes = stage.data;
        stage.* = .{};
        return bytes;
    }

    /// Room for a piece of `len` bytes at `offset` of transfer `txn`.
    ///
    /// Offset 0 opens the transfer (again, if it had begun: a page that
    /// starts over means it). Any other offset has to continue one exactly
    /// where it stopped, into the same target at the same total — a piece
    /// that does not is refused and the transfer dropped, never patched
    /// into a file with a hole in it.
    pub fn claim(self: *Stages, gpa: std.mem.Allocator, txn: []const u8, target: []const u8, total: usize, offset: usize, len: usize) StageError!Claim {
        if (total == 0 or total > stageLimit(target)) return error.TooLarge;
        if (!tokenValid(txn, TXN_MAX) or target.len == 0 or target.len > ISSUED_PATH_MAX) return error.BadChunk;
        var found: ?*Stage = null;
        for (&self.slots) |*s| {
            if (s.busy() and std.mem.eql(u8, s.txn(), txn)) {
                found = s;
                break;
            }
        }
        if (offset == 0) {
            const fresh = found orelse self.freeSlot(gpa);
            self.release(gpa, fresh);
            fresh.data = try gpa.alloc(u8, total);
            @memcpy(fresh.txn_buf[0..txn.len], txn);
            fresh.txn_len = txn.len;
            @memcpy(fresh.target_buf[0..target.len], target);
            fresh.target_len = target.len;
            found = fresh;
        }
        const st = found orelse return error.StageLost;
        if (!std.mem.eql(u8, st.target(), target) or st.data.len != total or offset != st.filled) {
            self.release(gpa, st);
            return error.StageLost;
        }
        if (len == 0 or len > total - offset) {
            self.release(gpa, st);
            return error.BadChunk;
        }
        return .{ .stage = st, .dest = st.data[offset..][0..len] };
    }

    /// An idle slot, or the one to evict: the least recently opened.
    fn freeSlot(self: *Stages, gpa: std.mem.Allocator) *Stage {
        for (&self.slots) |*slot| {
            if (!slot.busy()) return slot;
        }
        const oldest = &self.slots[self.next];
        self.next = (self.next + 1) % STAGE_SLOTS;
        self.release(gpa, oldest);
        return oldest;
    }
};

/// A write request's bytes, once they are all in.
pub const Incoming = struct {
    bytes: []u8,
    /// the stage that holds `bytes`, or null when one request carried them
    stage: ?*Stage,
};

const Received = enum { ready, pending, answered };

/// Decode a write request (writeTextFile / appdataWrite) toward `target`.
///
/// `.ready`: `incoming` holds the whole content — hand it to finishReceive when
/// done. `.pending`: a piece was staged and more are due. `.answered`:
/// `answer` holds the refusal the page is to get (too large, stage lost).
pub fn receive(self: *App, payload: []const u8, target: []const u8, output: []u8, incoming: *Incoming, answer: *[]const u8) anyerror!Received {
    const gpa = std.heap.page_allocator;
    // base64 needs no unescaping — its alphabet has nothing JSON would escape
    const b64 = jsonStringFieldRaw(payload, "b64") orelse return error.InvalidRequest;
    if (b64.len == 0 or b64.len > WRITE_B64_MAX) return error.InvalidRequest;
    const dec = std.base64.standard.Decoder;
    const len = dec.calcSizeForSlice(b64) catch return error.InvalidRequest;

    // one piece, no staging fields: the whole content, as before F3
    const total = jsonUintField(payload, "total") orelse {
        const bytes = gpa.alloc(u8, len) catch return error.HandlerFailed;
        dec.decode(bytes, b64) catch {
            gpa.free(bytes);
            return error.InvalidRequest;
        };
        incoming.* = .{ .bytes = bytes, .stage = null };
        return .ready;
    };
    const offset = jsonUintField(payload, "offset") orelse return error.InvalidRequest;
    var txn_buf: [TXN_MAX]u8 = undefined;
    const txn = jsonStringField(payload, "txn", &txn_buf) orelse return error.InvalidRequest;

    const got = self.stages.claim(gpa, txn, target, total, offset, len) catch |err| switch (err) {
        error.TooLarge => {
            answer.* = try tooLargeAnswerFor(output, stageLimit(target));
            return .answered;
        },
        error.StageLost => {
            answer.* = std.fmt.bufPrint(output, "{{\"error\":\"stage_lost\"}}", .{}) catch return error.HandlerFailed;
            return .answered;
        },
        error.BadChunk => return error.InvalidRequest,
        error.OutOfMemory => return error.HandlerFailed,
    };
    dec.decode(got.dest, b64) catch {
        self.stages.release(gpa, got.stage);
        return error.InvalidRequest;
    };
    got.stage.filled += len;
    if (!got.stage.complete()) return .pending;
    incoming.* = .{ .bytes = got.stage.data, .stage = got.stage };
    return .ready;
}

fn finishReceive(self: *App, incoming: Incoming) void {
    const gpa = std.heap.page_allocator;
    if (incoming.stage) |s| self.stages.release(gpa, s) else gpa.free(incoming.bytes);
}

/// finishReceive's alternative for a handler that has to wait before it
/// writes (chess.saveText's dialog): the bytes out of their stage slot, the
/// caller's to free with page_allocator.
pub fn takeReceived(self: *App, incoming: Incoming) []u8 {
    if (incoming.stage) |s| return self.stages.detach(s);
    return incoming.bytes;
}

pub fn pendingAnswer(output: []u8) anyerror![]const u8 {
    return std.fmt.bufPrint(output, "{{\"ok\":true,\"pending\":true}}", .{}) catch return error.HandlerFailed;
}

fn tooLargeAnswer(output: []u8) anyerror![]const u8 {
    return tooLargeAnswerFor(output, FILE_MAX_BYTES);
}

pub fn tooLargeAnswerFor(output: []u8, limit: usize) anyerror![]const u8 {
    return std.fmt.bufPrint(output, "{{\"tooLarge\":true,\"limit\":{d}}}", .{limit}) catch return error.HandlerFailed;
}

/// One piece of a file as the page gets it: {"b64":…,"more":…[,"bak":…]}.
/// The base64 is encoded straight into `output`, which is the SDK's result
/// buffer (BRIDGE_FRAME_MAX), so a piece costs no second copy.
pub fn chunkAnswer(output: []u8, bytes: []const u8, more: bool, bak: ?bool) anyerror![]const u8 {
    const enc = std.base64.standard.Encoder;
    const enc_len = enc.calcSize(bytes.len);
    var n: usize = 0;
    if (!jsonAppend(output, &n, "{\"b64\":\"")) return error.HandlerFailed;
    // the tail below is at most 27 bytes
    if (n + enc_len + 32 > output.len) return error.HandlerFailed;
    _ = enc.encode(output[n..][0..enc_len], bytes);
    n += enc_len;
    if (!jsonAppend(output, &n, if (more) "\",\"more\":true" else "\",\"more\":false")) return error.HandlerFailed;
    if (bak) |b| {
        if (!jsonAppend(output, &n, if (b) ",\"bak\":true" else ",\"bak\":false")) return error.HandlerFailed;
    }
    if (!jsonAppend(output, &n, "}")) return error.HandlerFailed;
    return output[0..n];
}

pub const ChunkRead = struct { n: usize, more: bool };

/// Up to CHUNK_BYTES of `path` from `offset`, into `buf` (CHUNK_BYTES + 1
/// long: the spare byte says whether more follows). null: no such file.
///
/// A first read (offset 0) also refuses a file over `limit` (FILE_MAX_BYTES,
/// or USER_FILE_MAX_BYTES for a picked file), by
/// reading the one byte past the limit — the same spare-byte idea the 256 KiB
/// read used, without a stat: readPositionalAll reports how much it read, so
/// a byte there means the file is too long.
fn readChunk(io: std.Io, path: []const u8, offset: usize, buf: []u8, limit: usize) error{ FileTooLarge, HandlerFailed }!?ChunkRead {
    if (offset > limit) return error.FileTooLarge;
    var file = std.Io.Dir.openFileAbsolute(io, path, .{}) catch |err| switch (err) {
        error.FileNotFound => return null,
        else => return error.HandlerFailed,
    };
    defer file.close(io);
    if (offset == 0) {
        var probe: [1]u8 = undefined;
        const past = file.readPositionalAll(io, &probe, limit) catch return error.HandlerFailed;
        if (past > 0) return error.FileTooLarge;
    }
    const n = file.readPositionalAll(io, buf[0 .. CHUNK_BYTES + 1], offset) catch return error.HandlerFailed;
    return .{ .n = @min(n, CHUNK_BYTES), .more = n > CHUNK_BYTES };
}

/// Raw (still-escaped) bytes of a JSON string field, without the quotes.
///
/// 25.1 (review-25.0 §6): found the way the number and boolean fields are
/// (jsonFieldValue) — through 25.0 it took the first `"key"` anywhere, so a
/// string value spelling the name ({"title":"name","name":"a.pgn"}, a
/// Chess.com user called `game`) hid the real field behind it.
pub fn jsonStringFieldRaw(payload: []const u8, key: []const u8) ?[]const u8 {
    var i = jsonFieldValue(payload, key) orelse return null;
    if (i >= payload.len or payload[i] != '"') return null;
    i += 1;
    const start = i;
    while (i < payload.len) : (i += 1) {
        if (payload[i] == '\\') {
            i += 1;
            continue;
        }
        if (payload[i] == '"') return payload[start..i];
    }
    return null;
}

/// A JSON string field, unescaped into `out`.
///
/// The scan above already had to understand `\` in order to find the closing
/// quote, but it handed back the raw slice — so every consumer received JSON
/// source rather than the value it encodes. The only consumer is a filesystem
/// path, and on Windows that meant `C:\\Users\\...`: each separator doubled,
/// because the page's JSON.stringify had escaped it and nothing un-escaped it
/// again. Some APIs shrug off a doubled separator; that is luck, not parsing.
///
/// Unknown escapes are rejected rather than passed through, so a malformed
/// payload fails the request instead of reaching the filesystem half-decoded.
pub fn jsonStringField(payload: []const u8, key: []const u8, out: []u8) ?[]const u8 {
    const raw = jsonStringFieldRaw(payload, key) orelse return null;
    var n: usize = 0;
    var i: usize = 0;
    while (i < raw.len) {
        if (n >= out.len) return null;
        const c = raw[i];
        if (c != '\\') {
            out[n] = c;
            n += 1;
            i += 1;
            continue;
        }
        if (i + 1 >= raw.len) return null;
        const esc = raw[i + 1];
        i += 2;
        switch (esc) {
            '"', '\\', '/' => {
                out[n] = esc;
                n += 1;
            },
            'b' => {
                out[n] = 0x08;
                n += 1;
            },
            'f' => {
                out[n] = 0x0C;
                n += 1;
            },
            'n' => {
                out[n] = '\n';
                n += 1;
            },
            'r' => {
                out[n] = '\r';
                n += 1;
            },
            't' => {
                out[n] = '\t';
                n += 1;
            },
            'u' => {
                // \uXXXX, surrogate pairs included — JSON.stringify emits these
                // for anything outside the BMP and for control characters.
                if (i + 4 > raw.len) return null;
                var cp: u21 = std.fmt.parseInt(u16, raw[i .. i + 4], 16) catch return null;
                i += 4;
                if (cp >= 0xD800 and cp <= 0xDBFF) {
                    if (i + 6 > raw.len or raw[i] != '\\' or raw[i + 1] != 'u') return null;
                    const lo = std.fmt.parseInt(u16, raw[i + 2 .. i + 6], 16) catch return null;
                    if (lo < 0xDC00 or lo > 0xDFFF) return null;
                    i += 6;
                    cp = 0x10000 + ((cp - 0xD800) << 10) + @as(u21, lo - 0xDC00);
                } else if (cp >= 0xDC00 and cp <= 0xDFFF) {
                    return null; // lone low surrogate
                }
                const len: usize = std.unicode.utf8CodepointSequenceLength(cp) catch return null;
                if (n + len > out.len) return null;
                n += std.unicode.utf8Encode(cp, out[n..]) catch return null;
            },
            else => return null,
        }
    }
    return out[0..n];
}

// ------------------------------------------------------- issued-path tokens
//
// Q1.2, the trust model. Until 6.0 chess.readTextFile / chess.writeTextFile
// took any absolute path the page named: the page is our own code and the
// webview has no `innerHTML`, but "the page is trusted" is not a security
// default — one injected string in a PGN comment rendered the wrong way and
// the bridge would read ~/.ssh/id_ed25519 for it.
//
// Now a path is readable/writable only if the NATIVE side issued it in this
// process, and only the native side's own events issue one:
//
//   * a drop (issueDroppedPaths above, v8-0-plan F3: the SDK's files_dropped
//     event, before the page hears "drop:files");
//   * a document the OS opened (chess.takeOpenFiles above, 24.0), because the OS,
//     not the page, chose those paths.
//
// The file dialogs issue nothing: they run natively (chess.openPgn /
// chess.saveText, v8-1-plan N2) and their path never reaches the page. Until
// then the page wrapped the SDK's dialogs and asked chess.issuePath to trust
// what they returned; that command is gone, so no path the page names is
// ever issued.
//
// A drop is still checked rather than taken whole (pathAllowed): a path is
// accepted only if it is
// absolute, contains no `.`/`..`/dot-prefixed component (that is ~/.ssh,
// ~/.config, ~/.zshrc and every other dotfile in one rule; `..` is refused
// rather than resolved because no dialog ever returns one), no `.app` bundle
// component on macOS, and lies under the user's home or a removable volume
// (/Volumes on macOS, a non-home drive on Windows) — but not under ~/Library
// or %APPDATA% / ~/AppData, except our own data directory. Symlinks are not
// resolved. This narrows "any absolute path" to "a user-picked file outside
// dotfiles and system directories"; it is not a sandbox, and the page still
// has to have asked for a dialog first for anything to be issued at all.
//
// The table is small and FIFO (ISSUED_MAX entries): a session that opens
// hundreds of files just forgets the oldest, and a new drop or open issues
// it again. Reads/writes of an unissued path answer
// {"error":"unissued_path"}, which host.js turns into UnissuedPathError.
const ISSUED_MAX: usize = 64;
const ISSUED_PATH_MAX: usize = 2048;

pub const IssuedPaths = struct {
    paths: [ISSUED_MAX][ISSUED_PATH_MAX]u8 = undefined,
    lens: [ISSUED_MAX]usize = [_]usize{0} ** ISSUED_MAX,
    next: usize = 0,

    fn contains(self: *const IssuedPaths, path: []const u8) bool {
        if (path.len == 0 or path.len > ISSUED_PATH_MAX) return false;
        for (self.lens, 0..) |len, i| {
            if (len == path.len and std.mem.eql(u8, self.paths[i][0..len], path)) return true;
        }
        return false;
    }

    fn add(self: *IssuedPaths, path: []const u8) void {
        if (path.len == 0 or path.len > ISSUED_PATH_MAX) return;
        if (self.contains(path)) return;
        @memcpy(self.paths[self.next][0..path.len], path);
        self.lens[self.next] = path.len;
        self.next = (self.next + 1) % ISSUED_MAX;
    }
};

/// What pathAllowed checks a dropped or OS-opened path against — plain
/// strings, so the rule is unit testable without an environment.
pub const PathPolicy = struct {
    /// $HOME (macOS) / %USERPROFILE% (Windows); "" when unknown, which leaves
    /// only removable volumes.
    home: []const u8,
    /// Our own data directory: the one place under ~/Library / AppData that
    /// is allowed.
    appdata_dir: []const u8,
    windows: bool,
};

pub fn isSep(c: u8, windows: bool) bool {
    return c == '/' or (windows and c == '\\');
}

/// `dir` with trailing separators removed.
fn trimSep(dir: []const u8, windows: bool) []const u8 {
    var end = dir.len;
    while (end > 0 and isSep(dir[end - 1], windows)) : (end -= 1) {}
    return dir[0..end];
}

/// Is `path` strictly inside `dir`? Case-insensitive: APFS and NTFS both are
/// by default, and a case game must not slip past a deny rule.
fn underDir(path: []const u8, dir_raw: []const u8, windows: bool) bool {
    const dir = trimSep(dir_raw, windows);
    if (dir.len == 0 or path.len <= dir.len) return false;
    if (!std.ascii.eqlIgnoreCase(path[0..dir.len], dir)) return false;
    return isSep(path[dir.len], windows);
}

/// Component names that mean "the system's tree, not the user's documents"
/// wherever they appear below a removable volume — a mounted boot volume
/// (`/Volumes/Macintosh HD/Users/…`) would otherwise bypass the ~/Library
/// rule by a second name.
const SYSTEM_COMPONENTS = [_][]const u8{ "Library", "System", "Applications", "private", "usr", "etc", "var", "bin", "sbin", "opt", "AppData", "Windows", "Program Files", "Program Files (x86)", "ProgramData" };

fn pathAllowed(policy: PathPolicy, path: []const u8) bool {
    if (path.len == 0 or path.len > ISSUED_PATH_MAX) return false;
    if (std.mem.indexOfScalar(u8, path, 0) != null) return false;

    // absolute, in the platform's own spelling
    if (policy.windows) {
        if (path.len < 3 or !std.ascii.isAlphabetic(path[0]) or path[1] != ':' or !isSep(path[2], true)) return false;
    } else {
        if (path[0] != '/') return false;
    }

    const seps: []const u8 = if (policy.windows) "/\\" else "/";

    // every component: no `.`, `..`, dotfile or (macOS) `.app` bundle
    var it = std.mem.splitAny(u8, path, seps);
    var index: usize = 0;
    while (it.next()) |comp| : (index += 1) {
        if (comp.len == 0) continue; // the leading `/`, a doubled or trailing separator
        if (policy.windows and index == 0) continue; // the drive letter, `C:`
        if (comp[0] == '.') return false;
        if (!policy.windows and std.ascii.endsWithIgnoreCase(comp, ".app")) return false;
    }

    const under_home = policy.home.len > 0 and underDir(path, policy.home, policy.windows);
    const removable = if (policy.windows)
        (policy.home.len == 0 or !std.ascii.eqlIgnoreCase(path[0..1], policy.home[0..1]))
    else
        std.mem.startsWith(u8, path, "/Volumes/");
    if (!under_home and !removable) return false;

    // our own data dir is the one system-config location that is fine
    if (policy.appdata_dir.len > 0 and underDir(path, policy.appdata_dir, policy.windows)) return true;

    if (under_home) {
        // ~/Library (macOS) and ~/AppData (Windows) are the OS's, not the user's
        const home = trimSep(policy.home, policy.windows);
        const rest = path[home.len + 1 ..];
        var rest_it = std.mem.splitAny(u8, rest, seps);
        // 30.0: the first *named* component — `~//Library/x` (or `~\\AppData`)
        // has an empty one first, and that empty one used to be the one
        // compared, so a doubled separator walked past the rule
        var first: []const u8 = "";
        while (rest_it.next()) |comp| {
            if (comp.len > 0) {
                first = comp;
                break;
            }
        }
        if (first.len == 0) return false;
        const denied = if (policy.windows) "AppData" else "Library";
        if (std.ascii.eqlIgnoreCase(first, denied)) return false;
        return true;
    }

    // a removable volume: refuse the system trees a mounted boot disk carries
    var vol_it = std.mem.splitAny(u8, path, seps);
    var vol_index: usize = 0;
    while (vol_it.next()) |comp| : (vol_index += 1) {
        // skip `/Volumes/<name>` (posix: "", "Volumes", name) and `D:` (windows)
        if (comp.len == 0) continue;
        if (!policy.windows and vol_index <= 2) continue;
        if (policy.windows and vol_index == 0) continue;
        for (SYSTEM_COMPONENTS) |sys| {
            if (std.ascii.eqlIgnoreCase(comp, sys)) return false;
        }
    }
    return true;
}

fn unissuedPath(output: []u8) anyerror![]const u8 {
    return std.fmt.bufPrint(output, "{{\"error\":\"unissued_path\"}}", .{}) catch return error.HandlerFailed;
}

// 23.0 (review-22.0 §5A.2 X2): chess.writeTextFile is gone. Nothing in the
// page had called it since the file dialogs moved native (v8-1-plan N2:
// saveText writes what the user picked, through dialogs.zig), yet it could
// truncate and rewrite any path issued to the page — every file ever dropped
// on the window or opened by the OS, .pgn or not, following symlinks. A
// compromised page had a write primitive nobody was using.

fn readTextFile(context: *anyopaque, invocation: native_sdk.bridge.Invocation, output: []u8) anyerror![]const u8 {
    const self: *App = @ptrCast(@alignCast(context));
    var path_buf: [4096]u8 = undefined;
    const payload = invocation.request.payload;
    const path = jsonStringField(payload, "path", &path_buf) orelse return error.InvalidRequest;
    if (path.len == 0) return error.InvalidRequest;
    // Q1.2: only a path the native side issued this process (see IssuedPaths)
    if (!self.issued.contains(path)) return unissuedPath(output);
    // v8-0-plan F3: which piece; absent is the first
    const offset = jsonUintField(payload, "offset") orelse 0;

    // Heap, not stack: the 256 KiB this used to hold in two stack buffers is
    // now a 512 KiB piece, on a handler that already sits under the SDK's own
    // 1 MiB result buffer.
    const gpa = std.heap.page_allocator;
    const buf = gpa.alloc(u8, CHUNK_BYTES + 1) catch return error.HandlerFailed;
    defer gpa.free(buf);

    // Too big is refused, never truncated: a file past the buffer once
    // came back as its first 256 KiB, and a PGN library lost every game past
    // the cut while the one straddling it read as a syntax error. readChunk's
    // probe keeps "too big" something the caller can be told about.
    const got = (readChunk(self.io, path, offset, buf, USER_FILE_MAX_BYTES) catch |err| switch (err) {
        error.FileTooLarge => return tooLargeAnswerFor(output, USER_FILE_MAX_BYTES),
        error.HandlerFailed => return error.HandlerFailed,
    }) orelse return error.HandlerFailed;
    if (offset == 0 and got.n == 0) return error.InvalidRequest;

    // JSON object, not a bare string: the result has to be able to say whether
    // it is the whole file. base64 never contains a character JSON escapes, so
    // it can be quoted as-is.
    return chunkAnswer(output, buf[0..got.n], got.more, null);
}

// ------------------------------------------------------------ app data (Q1.1)
//
// One file per profile key, profile/<key>.json, in the per-user data
// directory. The page owns their contents (schema, the manifest, the
// corrupt-file banner); this side only promises three things:
//
//   * a write is atomic and durable — the bytes go to a tmp file whose name
//     is unique to this write (two windows must not share one tmp and
//     interleave their bytes), that file is flushed to the disk before it is
//     renamed, the previous file is renamed to <key>.json.bak, and the tmp
//     is renamed into place. A crash at any point leaves either the old file
//     or the new one, never a half-written one;
//   * a read that finds nothing usable in <key>.json — no file, or a
//     zero-length one, which is what the gap between those two renames looks
//     like after a crash — falls back to <key>.json.bak, so the last good
//     copy is reachable rather than merely written (6.1);
//   * a read says which of four things happened: {b64,bak} (the file, base64
//     so no JSON escaping is done here, and whether it came from the .bak),
//     {missing:true} (no file and no .bak — nothing written yet),
//     {empty:true} (a zero-length file and no usable .bak: something went
//     wrong), or {tooLarge:true,limit}.
//
// The text rides as base64 in both directions (host.js does the conversion),
// for the same reason chess.readTextFile does: the bridge frame is JSON and
// base64 is the one encoding that needs no escaping on the Zig side. Every
// request names its `key` (storeKeyValid); both directions travel in pieces
// past CHUNK_BYTES: a read's later pieces name their `offset` and whether
// the first came from the .bak, so every piece comes from the same file.
//
// The two filesystem calls this needs beyond what the file handlers above
// already use — create the directory, rename — are isolated in fsMakePath /
// fsRename so a std.Io API mismatch is a one-line fix in one place.

pub fn fsMakePath(io: std.Io, dir: []const u8) void {
    // std.Io.Dir.createDirPath (0.16's makePath) with an absolute sub-path;
    // an existing directory is not an error worth reporting here — the file
    // create right after it is what fails loudly.
    std.Io.Dir.cwd().createDirPath(io, dir) catch {};
}

fn fsRename(io: std.Io, from: []const u8, to: []const u8) !void {
    const cwd = std.Io.Dir.cwd();
    try std.Io.Dir.rename(cwd, from, cwd, to, io);
}

/// Flush one file's bytes to the disk. Isolated next to fsMakePath / fsRename
/// for the same reason: a std.Io API mismatch stays a one-line fix.
fn fsSync(io: std.Io, file: *std.Io.File) !void {
    try file.sync(io);
}

pub fn appdataUnavailable(output: []u8) anyerror![]const u8 {
    return std.fmt.bufPrint(output, "{{\"error\":\"no_appdata_dir\"}}", .{}) catch return error.HandlerFailed;
}

/// The data directory, for About ("数据位置"): the profile is the folder of
/// key files inside it, so the directory is the honest answer.
fn appdataPath(context: *anyopaque, invocation: native_sdk.bridge.Invocation, output: []u8) anyerror![]const u8 {
    const self: *App = @ptrCast(@alignCast(context));
    _ = invocation;
    if (self.appdata_dir.len == 0) return appdataUnavailable(output);
    var n: usize = 0;
    if (!jsonAppend(output, &n, "{\"path\":")) return error.HandlerFailed;
    // v25.4: the same escaper as takeOpenFiles — %APPDATA% is the user's to set
    if (!jsonAppendName(output, &n, self.appdata_dir)) return error.HandlerFailed;
    if (!jsonAppend(output, &n, "}")) return error.HandlerFailed;
    return output[0..n];
}

/// The store key a request names (v8-0-plan F3). Every request has one, and
/// one that is missing or not a valid key fails the request.
fn requestKey(payload: []const u8, buf: []u8) error{InvalidRequest}![]const u8 {
    const key = jsonStringField(payload, "key", buf) orelse return error.InvalidRequest;
    if (!storeKeyValid(key)) return error.InvalidRequest;
    return key;
}

fn appdataRead(context: *anyopaque, invocation: native_sdk.bridge.Invocation, output: []u8) anyerror![]const u8 {
    const self: *App = @ptrCast(@alignCast(context));
    const payload = invocation.request.payload;
    var key_buf: [STORE_KEY_MAX]u8 = undefined;
    const key = try requestKey(payload, &key_buf);
    const offset = jsonUintField(payload, "offset") orelse 0;
    var path_buf: [1200]u8 = undefined;
    var bak_buf: [1200]u8 = undefined;
    const path = self.appdataFile(&path_buf, key, "") orelse return appdataUnavailable(output);
    const bak_path = self.appdataFile(&bak_buf, key, BAK_SUFFIX) orelse return appdataUnavailable(output);

    // Heap, not stack, like readTextFile: one piece and its spare byte.
    const gpa = std.heap.page_allocator;
    const buf = gpa.alloc(u8, CHUNK_BYTES + 1) catch return error.HandlerFailed;
    defer gpa.free(buf);

    // a later piece comes from the file the first one did, which the page
    // says (`bak`) — deciding again could splice the .bak onto the main file
    if (offset > 0) {
        const from_bak = jsonBoolField(payload, "bak") orelse false;
        const later = (readChunk(self.io, if (from_bak) bak_path else path, offset, buf, FILE_MAX_BYTES) catch |err| switch (err) {
            error.FileTooLarge => return tooLargeAnswer(output),
            error.HandlerFailed => return error.HandlerFailed,
        }) orelse return error.HandlerFailed;
        return chunkAnswer(output, buf[0..later.n], later.more, from_bak);
    }

    // 6.1: the .bak stopped being write-only. The main file wins whenever it
    // holds bytes; only when it holds none does the previous copy answer.
    // A zero-length file is not a fresh install — an interrupted write leaves
    // one — so it falls through to the .bak rather than reading as missing.
    const main_got = readChunk(self.io, path, 0, buf, FILE_MAX_BYTES) catch |err| switch (err) {
        error.FileTooLarge => return tooLargeAnswer(output),
        error.HandlerFailed => return error.HandlerFailed,
    };
    if (main_got) |got| {
        if (got.n > 0) return chunkAnswer(output, buf[0..got.n], got.more, false);
    }
    const bak_got = readChunk(self.io, bak_path, 0, buf, FILE_MAX_BYTES) catch |err| switch (err) {
        error.FileTooLarge => return tooLargeAnswer(output),
        error.HandlerFailed => return error.HandlerFailed,
    };
    if (bak_got) |got| {
        if (got.n > 0) return chunkAnswer(output, buf[0..got.n], got.more, true);
    }
    // Nothing in either place. Tell the two cases apart: a main file that
    // exists but is empty is damage, not a fresh install.
    if (main_got != null) return std.fmt.bufPrint(output, "{{\"empty\":true}}", .{}) catch return error.HandlerFailed;
    return std.fmt.bufPrint(output, "{{\"missing\":true}}", .{}) catch return error.HandlerFailed;
}

fn appdataWrite(context: *anyopaque, invocation: native_sdk.bridge.Invocation, output: []u8) anyerror![]const u8 {
    const self: *App = @ptrCast(@alignCast(context));
    if (self.appdata_dir.len == 0) return appdataUnavailable(output);
    const payload = invocation.request.payload;
    var key_buf: [STORE_KEY_MAX]u8 = undefined;
    const key = try requestKey(payload, &key_buf);

    // v8-0-plan F3: whole, or staged piece by piece under "appdata:<key>" —
    // a name no issued path (always absolute) can share
    var target_buf: [STORE_KEY_MAX + 16]u8 = undefined;
    const target = std.fmt.bufPrint(&target_buf, "appdata:{s}", .{key}) catch return error.HandlerFailed;
    var incoming: Incoming = undefined;
    var answer: []const u8 = "";
    switch (try receive(self, payload, target, output, &incoming, &answer)) {
        .answered => return answer,
        .pending => return pendingAnswer(output),
        .ready => {},
    }
    defer finishReceive(self, incoming);
    try appdataCommit(self, key, incoming.bytes);
    return std.fmt.bufPrint(output, "{{\"ok\":true}}", .{}) catch return error.HandlerFailed;
}

/// The atomic, durable write the section comment promises, for one data file.
fn appdataCommit(self: *App, key: []const u8, bytes: []const u8) anyerror!void {
    var main_buf: [1200]u8 = undefined;
    var tmp_buf: [1200]u8 = undefined;
    var bak_buf: [1200]u8 = undefined;
    var dir_buf: [1200]u8 = undefined;
    const main_path = self.appdataFile(&main_buf, key, "") orelse return error.HandlerFailed;
    // 6.1: a tmp name unique to this write. One fixed name meant two windows
    // (or one window whose next flush started before the last finished) both
    // created the same file with .truncate and interleaved their bytes, and
    // both then renamed that mixture into place.
    const seq = self.appdata_seq;
    self.appdata_seq +%= 1;
    var tmp_suffix_buf: [96]u8 = undefined;
    // The App's own address plus the per-write counter. Not a clock: 0.16's
    // std.time has no milliTimestamp, and reaching for a platform-specific
    // pid would put an #if in the one place this file keeps portable. Two
    // processes need the same heap address AND the same counter value at the
    // same moment to collide, which is the pre-6.1 behaviour, not worse.
    const tmp_suffix = std.fmt.bufPrint(&tmp_suffix_buf, "{s}.{x}.{d}", .{ TMP_SUFFIX, @intFromPtr(self), seq }) catch return error.HandlerFailed;
    const tmp_path = self.appdataFile(&tmp_buf, key, tmp_suffix) orelse return error.HandlerFailed;
    const bak_path = self.appdataFile(&bak_buf, key, BAK_SUFFIX) orelse return error.HandlerFailed;
    const dir = std.fmt.bufPrint(&dir_buf, "{s}{s}{s}", .{ self.appdata_dir, SEP, STORE_DIR }) catch return error.HandlerFailed;

    fsMakePath(self.io, dir);
    return commitFile(self.io, tmp_path, main_path, bak_path, bytes);
}

/// The file steps of appdataCommit: tmp written and synced, the old file to
/// .bak, tmp into place. 30.0: a step that fails takes its tmp file with it.
/// Through 29.0 a failed write, sync or rename left `<key>.tmp.<addr>.<n>`
/// behind — a new name every time, so a store that kept failing (a full disk,
/// a locked .bak) filled the profile folder with them.
fn commitFile(io: std.Io, tmp_path: []const u8, main_path: []const u8, bak_path: []const u8, bytes: []const u8) anyerror!void {
    var file = std.Io.Dir.createFileAbsolute(io, tmp_path, .{ .truncate = true }) catch return error.HandlerFailed;
    var placed = false;
    defer if (!placed) std.Io.Dir.deleteFileAbsolute(io, tmp_path) catch {};
    {
        defer file.close(io);
        file.writeStreamingAll(io, bytes) catch return error.HandlerFailed;
        // 6.1: rename is atomic, the write behind it is not. Without this a
        // power loss could make the rename durable and the bytes not, which
        // is exactly how a zero-length data file appears.
        fsSync(io, &file) catch return error.HandlerFailed;
    }
    // previous file → .bak (there is none on the very first write)
    fsRename(io, main_path, bak_path) catch |err| switch (err) {
        error.FileNotFound => {},
        else => return error.HandlerFailed,
    };
    // tmp → the data file: the one step that makes the new data visible
    fsRename(io, tmp_path, main_path) catch return error.HandlerFailed;
    placed = true;
}

// ------------------------------------------------------------ self-test (7.5)
//
// 6.0 to 7.3 shipped an app whose engine never started, and every check the
// release ran was green: CI drove Chromium and WebKit, never the packaged app
// with its own WebView. CHESS_SELFTEST=1 makes the packaged app answer one
// question about itself — can the page, as shipped, start Stockfish and get a
// move — and the platform build pipelines ask it before they package.
//
// The page does the work (it is the thing under test); this side only says
// whether the mode is on and, when the page reports, writes the report to
// CHESS_SELFTEST_OUT and exits with 0 (ok) or 1. Off by default: without the
// variable, selftestMode answers {"on":false} and selftestReport refuses.

pub fn selftestOn(self: *const App) bool {
    const v = self.env_map.get("CHESS_SELFTEST") orelse return false;
    return std.mem.eql(u8, v, "1");
}

/// v8-2-plan §9 M4 评审修正: the automation driver's seams
/// (CHESS_SELFTEST_SCENARIO here, CHESS_SYNC_BASE in sync.zig) open only in
/// a self-test launch of a -Dautomation=true build. A release exe is built
/// without it, so no environment a person's machine has can point its syncs
/// elsewhere or keep it up after a report; its plain self-test
/// (CHESS_SELFTEST=1 alone, the build workflows' selftest step) is unchanged.
pub fn seamsOpen(self: *const App) bool {
    if (comptime !automation_build) return false;
    return seamsOpenFor(true, selftestOn(self));
}

fn seamsOpenFor(automation: bool, selftest: bool) bool {
    return automation and selftest;
}

/// v8-2-plan V1 step 2: CHESS_SELFTEST_SCENARIO names a page-side scenario
/// (selftest-scenarios.js) for the automation build's driver
/// (scripts/automation-scenarios.mjs) — a plain token, or null. Only when
/// the seams are open (seamsOpen).
fn selftestScenario(self: *const App) ?[]const u8 {
    if (comptime !automation_build) return null;
    return selftestScenarioOf(self.env_map, seamsOpen(self));
}

fn selftestScenarioOf(env: *const std.process.Environ.Map, open: bool) ?[]const u8 {
    if (!open) return null;
    const v = env.get("CHESS_SELFTEST_SCENARIO") orelse return null;
    return if (tokenValid(v, 32)) v else null;
}

fn selftestMode(context: *anyopaque, invocation: native_sdk.bridge.Invocation, output: []u8) anyerror![]const u8 {
    const self: *App = @ptrCast(@alignCast(context));
    _ = invocation;
    return selftestModeAnswer(output, selftestOn(self), selftestScenario(self));
}

/// {"on":…}, and the scenario's name when one is set (a token: no escaping).
fn selftestModeAnswer(output: []u8, on: bool, scenario: ?[]const u8) anyerror![]const u8 {
    if (scenario) |name| return std.fmt.bufPrint(output, "{{\"on\":true,\"scenario\":\"{s}\"}}", .{name}) catch return error.HandlerFailed;
    return std.fmt.bufPrint(output, "{{\"on\":{s}}}", .{if (on) "true" else "false"}) catch return error.HandlerFailed;
}

/// The report the page sends is written as-is: it is the page's own JSON, and
/// the pipeline reads it back with a JSON parser. `"ok":true` in it decides
/// the exit code.
fn selftestOk(payload: []const u8) bool {
    return std.mem.indexOf(u8, payload, "\"ok\":true") != null;
}

fn selftestReport(context: *anyopaque, invocation: native_sdk.bridge.Invocation, output: []u8) anyerror![]const u8 {
    const self: *App = @ptrCast(@alignCast(context));
    if (!selftestOn(self)) return error.InvalidRequest;
    const payload = invocation.request.payload;
    if (self.env_map.get("CHESS_SELFTEST_OUT")) |path| {
        if (path.len > 0) {
            if (std.Io.Dir.createFileAbsolute(self.io, path, .{ .truncate = true })) |file| {
                var f = file;
                f.writeStreamingAll(self.io, payload) catch {};
                f.close(self.io);
            } else |_| {}
        }
    }
    // v8-2-plan V1 step 2: a scenario reports more than once (each report
    // replaces the file), and the app stays up for the driver, which ends
    // the process itself once it has read what it needs
    if (selftestScenario(self) != null) return std.fmt.bufPrint(output, "{{\"written\":true}}", .{}) catch return error.HandlerFailed;
    std.process.exit(if (selftestOk(payload)) 0 else 1);
}

/// 26.0 H (v25-1-plan §5 item 3): the screenshot gate as a handshake. Until
/// 25.4 the page held each page for a fixed five seconds after "shot:<name>"
/// and the driver raced to capture inside them; a slow first capture on a
/// cold runner (25.1, 25.4) took the picture after the page had moved on.
/// Now the driver (automation-scenarios.mjs, through the automation server's
/// `bridge` verb) sends {"shot":"<name>"} once it has the picture, and the
/// page, held on that shot, asks with {} until the answer names it — its own
/// limit, not a race, is what fails a shot that never comes. The last name
/// acknowledged, one plain token.
pub const ShotAck = struct {
    buf: [32]u8 = undefined,
    len: usize = 0,

    /// {"shot":"<name>"} records the name; a payload without "shot" only asks.
    pub fn take(self: *ShotAck, payload: []const u8) !void {
        const shot = jsonStringFieldRaw(payload, "shot") orelse return;
        if (!tokenValid(shot, self.buf.len)) return error.InvalidRequest;
        @memcpy(self.buf[0..shot.len], shot);
        self.len = shot.len;
    }

    pub fn answer(self: *const ShotAck, output: []u8) ![]const u8 {
        return std.fmt.bufPrint(output, "{{\"shot\":\"{s}\"}}", .{self.buf[0..self.len]}) catch return error.HandlerFailed;
    }
};

/// Only while the seams are open: a release build, or a launch that is not
/// an automation self-test, refuses it like a command it does not have.
fn selftestAck(context: *anyopaque, invocation: native_sdk.bridge.Invocation, output: []u8) anyerror![]const u8 {
    const self: *App = @ptrCast(@alignCast(context));
    if (!seamsOpen(self)) return error.InvalidRequest;
    try self.shot_ack.take(invocation.request.payload);
    return self.shot_ack.answer(output);
}

test "26.0 H: the shot handshake records a token and answers the last one" {
    var ack = ShotAck{};
    var out: [64]u8 = undefined;
    try std.testing.expectEqualStrings("{\"shot\":\"\"}", try ack.answer(&out));
    try ack.take("{}");
    try std.testing.expectEqualStrings("{\"shot\":\"\"}", try ack.answer(&out));
    try ack.take("{\"shot\":\"zh-train-course\"}");
    try std.testing.expectEqualStrings("{\"shot\":\"zh-train-course\"}", try ack.answer(&out));
    // asking does not clear it; a name that is not a plain token is refused
    // and changes nothing
    try ack.take("{\"ask\":true}");
    try std.testing.expectError(error.InvalidRequest, ack.take("{\"shot\":\"a\\\"b\"}"));
    try std.testing.expectError(error.InvalidRequest, ack.take("{\"shot\":\"\"}"));
    try std.testing.expectError(error.InvalidRequest, ack.take("{\"shot\":\"" ++ "x" ** 33 ++ "\"}"));
    try std.testing.expectEqualStrings("{\"shot\":\"zh-train-course\"}", try ack.answer(&out));
}

test "V1 seams: CHESS_SYNC_BASE and CHESS_SELFTEST_SCENARIO are read only in self-test mode" {
    var env = std.process.Environ.Map.init(std.testing.allocator);
    defer env.deinit();
    var app_state = App{ .env_map = &env, .io = undefined };
    // as an automation build sees them (the switch itself: the next test)
    const open = struct {
        fn of(a: *const App) bool {
            return seamsOpenFor(true, selftestOn(a));
        }
    }.of;
    const syncBaseOf = @import("sync.zig").syncBaseOf;
    try env.put("CHESS_SYNC_BASE", "http://127.0.0.1:8123");
    try env.put("CHESS_SELFTEST_SCENARIO", "sync");
    // a launch without CHESS_SELFTEST=1 — every release launch — sees neither
    try std.testing.expectEqualStrings("", syncBase(&app_state));
    try std.testing.expectEqualStrings("", syncBaseOf(&env, open(&app_state)));
    try std.testing.expect(selftestScenario(&app_state) == null);
    try std.testing.expect(selftestScenarioOf(&env, open(&app_state)) == null);
    var out: [64]u8 = undefined;
    try std.testing.expectEqualStrings("{\"on\":false}", try selftestModeAnswer(&out, selftestOn(&app_state), selftestScenarioOf(&env, open(&app_state))));
    try env.put("CHESS_SELFTEST", "1");
    try std.testing.expectEqualStrings("http://127.0.0.1:8123", syncBaseOf(&env, open(&app_state)));
    try std.testing.expectEqualStrings("sync", selftestScenarioOf(&env, open(&app_state)).?);
    try std.testing.expectEqualStrings("{\"on\":true,\"scenario\":\"sync\"}", try selftestModeAnswer(&out, true, selftestScenarioOf(&env, open(&app_state))));
    try std.testing.expectEqualStrings("{\"on\":true}", try selftestModeAnswer(&out, true, null));
    // a base is a loopback http:// origin and nothing else
    for ([_][]const u8{ "http://example.com:80", "https://127.0.0.1:8123", "http://127.0.0.1:", "http://127.0.0.1:80/x", "http://127.0.0.1:123456", "http://127.0.0.10:80" }) |bad| {
        try env.put("CHESS_SYNC_BASE", bad);
        try std.testing.expectEqualStrings("", syncBaseOf(&env, open(&app_state)));
    }
    // a scenario name is a plain token: it goes into JSON unescaped
    try env.put("CHESS_SELFTEST_SCENARIO", "a\"b");
    try std.testing.expect(selftestScenarioOf(&env, open(&app_state)) == null);
    try env.put("CHESS_SELFTEST_SCENARIO", "");
    try std.testing.expect(selftestScenarioOf(&env, open(&app_state)) == null);
}

test "V1 seams (M4 评审修正): a build without -Dautomation=true reads neither, even in self-test mode" {
    var env = std.process.Environ.Map.init(std.testing.allocator);
    defer env.deinit();
    var app_state = App{ .env_map = &env, .io = undefined };
    try env.put("CHESS_SELFTEST", "1");
    try env.put("CHESS_SYNC_BASE", "http://127.0.0.1:8123");
    try env.put("CHESS_SELFTEST_SCENARIO", "sync");
    // the plain packaged self-test is on in every build
    try std.testing.expect(selftestOn(&app_state));
    if (automation_build) {
        try std.testing.expectEqualStrings("http://127.0.0.1:8123", syncBase(&app_state));
        try std.testing.expectEqualStrings("sync", selftestScenario(&app_state).?);
    } else {
        try std.testing.expectEqualStrings("", syncBase(&app_state));
        try std.testing.expect(selftestScenario(&app_state) == null);
        var out: [64]u8 = undefined;
        try std.testing.expectEqualStrings("{\"on\":true}", try selftestModeAnswer(&out, selftestOn(&app_state), selftestScenario(&app_state)));
    }
    // and the switch itself, both ways, whatever this test binary was built with
    try std.testing.expect(selftestScenarioOf(&env, false) == null);
    try std.testing.expectEqualStrings("sync", selftestScenarioOf(&env, true).?);
    try std.testing.expect(!seamsOpenFor(false, true));
    try std.testing.expect(!seamsOpenFor(true, false));
    try std.testing.expect(seamsOpenFor(true, true));
}

test "the builtin bridge grants exactly the SDK commands the page calls" {
    // the list is what host.js reaches for; a name with a typo is a feature
    // that silently falls back to the browser path, which is the 5.0–5.2 bug
    for (BUILTIN_COMMANDS) |name| {
        try std.testing.expect(std.mem.startsWith(u8, name, "native-sdk."));
        try std.testing.expect(std.mem.indexOfScalar(u8, name[11..], '.') != null);
    }
    try std.testing.expectEqual(@as(usize, 7), BUILTIN_COMMANDS.len);
}

test "the self-test report decides the exit code by its ok field" {
    try std.testing.expect(selftestOk("{\"ok\":true,\"move\":\"e2e4\"}"));
    try std.testing.expect(!selftestOk("{\"ok\":false,\"err\":\"CompileError\"}"));
    try std.testing.expect(!selftestOk("{}"));
}

test "the self-test mode is off unless CHESS_SELFTEST is exactly 1" {
    var env = std.process.Environ.Map.init(std.testing.allocator);
    defer env.deinit();
    var app_state = App{ .env_map = &env, .io = undefined };
    try std.testing.expect(!selftestOn(&app_state));
    try env.put("CHESS_SELFTEST", "yes");
    try std.testing.expect(!selftestOn(&app_state));
    try env.put("CHESS_SELFTEST", "1");
    try std.testing.expect(selftestOn(&app_state));
}

test "every app command has a chess. name and no two share one" {
    for (APP_COMMANDS, 0..) |cmd, i| {
        try std.testing.expect(std.mem.startsWith(u8, cmd.name, "chess."));
        for (APP_COMMANDS[i + 1 ..]) |other| {
            try std.testing.expect(!std.mem.eql(u8, cmd.name, other.name));
        }
        // a handler of one kind or the other, never both, never neither
        try std.testing.expect((cmd.invoke_fn == null) != (cmd.async_fn == null));
    }
    try std.testing.expectEqual(@as(usize, 17), APP_COMMANDS.len);
}

test "the network commands are asynchronous and reach the SDK's async registry" {
    // v8-1-plan N1: the two that talk to another host never run on the loop
    var env = std.process.Environ.Map.init(std.testing.allocator);
    defer env.deinit();
    var app_state = App{ .env_map = &env, .io = undefined };
    const d = app_state.bridge();
    for ([_][]const u8{ "chess.fetchGames", "chess.checkUpdate" }) |name| {
        try std.testing.expect(d.async_registry.find(name) != null);
        try std.testing.expect(d.registry.find(name) == null);
    }
    try std.testing.expect(d.registry.find("chess.fetchProgress") != null);
    try std.testing.expectEqual(APP_COMMANDS.len, d.registry.handlers.len + d.async_registry.handlers.len);
    // …and every one of them, of either kind, has its origin policy
    for (APP_COMMANDS) |cmd| try std.testing.expect(d.policy.find(cmd.name) != null);
}

test "one piece each way fits the SDK's bridge frame" {
    const enc = std.base64.standard.Encoder;
    const dec = std.base64.standard.Decoder;
    // v8-0-plan F3. A full chunk's base64 is exactly the most a write piece
    // may carry, and it decodes back into a chunk. base64 grows a payload by
    // 4/3, so this is the pair that breaks first if CHUNK_BYTES moves.
    try std.testing.expectEqual(enc.calcSize(CHUNK_BYTES), WRITE_B64_MAX);
    try std.testing.expect(try dec.calcSizeUpperBound(WRITE_B64_MAX) >= CHUNK_BYTES);
    // The request: that piece, plus the longest issued path at its worst
    // escaping (\u00XX, six bytes a byte) and the other fields.
    try std.testing.expect(WRITE_B64_MAX + 6 * ISSUED_PATH_MAX + 512 <= BRIDGE_FRAME_MAX);
    // The answer: a full piece inside {"b64":…,"more":…,"bak":…}, inside the
    // SDK's {"id":…,"ok":true,"result":…} with its 64-byte id.
    try std.testing.expect(enc.calcSize(CHUNK_BYTES) + 32 + 8 + 64 + 32 <= BRIDGE_FRAME_MAX);
    // BRIDGE_FRAME_MAX is the SDK's number, where this SDK names it
    if (comptime @hasDecl(native_sdk.bridge, "max_message_bytes")) {
        try std.testing.expect(BRIDGE_FRAME_MAX <= native_sdk.bridge.max_message_bytes);
    }
    if (comptime @hasDecl(native_sdk.bridge, "max_result_bytes")) {
        try std.testing.expect(BRIDGE_FRAME_MAX <= native_sdk.bridge.max_result_bytes);
    }
    // the plan's floor, in whole pieces
    try std.testing.expect(FILE_MAX_BYTES >= 16 * 1024 * 1024);
    try std.testing.expectEqual(@as(usize, 0), FILE_MAX_BYTES % CHUNK_BYTES);
}

test "an oversized file answers with a refusal naming the limit, not a truncated file" {
    // The handlers cannot be called without an SDK Invocation and an Io, but
    // the answer they write is exactly what host.js keys on.
    var out: [64]u8 = undefined;
    try std.testing.expectEqualStrings("{\"tooLarge\":true,\"limit\":16777216}", try tooLargeAnswer(&out));
}

test "a file the player picked may be 64 MiB (export all data), an appdata file stays at 16 MiB" {
    try std.testing.expectEqual(@as(usize, 0), USER_FILE_MAX_BYTES % CHUNK_BYTES);
    try std.testing.expect(USER_FILE_MAX_BYTES >= 4 * FILE_MAX_BYTES);
    try std.testing.expectEqual(FILE_MAX_BYTES, stageLimit("appdata:lib00"));
    try std.testing.expectEqual(USER_FILE_MAX_BYTES, stageLimit("/Users/me/chessboard-all.json"));
    var out: [64]u8 = undefined;
    try std.testing.expectEqualStrings("{\"tooLarge\":true,\"limit\":67108864}", try tooLargeAnswerFor(&out, USER_FILE_MAX_BYTES));
    const gpa = std.testing.allocator;
    var stages: Stages = .{};
    defer stages.releaseAll(gpa);
    // past 16 MiB: refused toward the store, taken toward a picked file
    try std.testing.expectError(error.TooLarge, stages.claim(gpa, "t", "appdata:x", FILE_MAX_BYTES + 1, 0, 1));
    const got = try stages.claim(gpa, "u", "/Users/me/all.json", FILE_MAX_BYTES + 1, 0, 1);
    try std.testing.expectEqual(FILE_MAX_BYTES + 1, got.stage.data.len);
    try std.testing.expectError(error.TooLarge, stages.claim(gpa, "v", "/Users/me/all.json", USER_FILE_MAX_BYTES + 1, 0, 1));
}

test "a 2 MB file crosses the bridge in pieces and comes back byte for byte" {
    const gpa = std.testing.allocator;
    const enc = std.base64.standard.Encoder;
    const dec = std.base64.standard.Decoder;
    // not a multiple of the chunk or of 3, so the last piece is short and
    // its base64 is padded
    const total: usize = 2 * 1024 * 1024 + 7;
    const src = try gpa.alloc(u8, total);
    defer gpa.free(src);
    for (src, 0..) |*b, i| b.* = @truncate(i *% 2654435761 >> 7);

    // Write: the page's pieces, each base64'd on its own, staged by `claim`
    // and complete exactly when the last one is in.
    var stages: Stages = .{};
    defer stages.releaseAll(gpa);
    const b64_buf = try gpa.alloc(u8, WRITE_B64_MAX);
    defer gpa.free(b64_buf);
    var offset: usize = 0;
    var pieces: usize = 0;
    var written = false;
    while (offset < total) : (pieces += 1) {
        const n = @min(CHUNK_BYTES, total - offset);
        const b64 = enc.encode(b64_buf[0..enc.calcSize(n)], src[offset..][0..n]);
        try std.testing.expect(b64.len <= WRITE_B64_MAX);
        const len = try dec.calcSizeForSlice(b64);
        const got = try stages.claim(gpa, "p1-a", "appdata:library", total, offset, len);
        try dec.decode(got.dest, b64);
        got.stage.filled += len;
        offset += n;
        try std.testing.expectEqual(offset == total, got.stage.complete());
        if (got.stage.complete()) {
            try std.testing.expectEqualSlices(u8, src, got.stage.data);
            stages.release(gpa, got.stage);
            written = true;
        }
    }
    try std.testing.expect(written);
    try std.testing.expectEqual(@as(usize, 5), pieces);

    // Read: the handler's pieces, each inside the frame, reassembled.
    const out = try gpa.alloc(u8, BRIDGE_FRAME_MAX);
    defer gpa.free(out);
    const back = try gpa.alloc(u8, total);
    defer gpa.free(back);
    var at: usize = 0;
    while (at < total) {
        const n = @min(CHUNK_BYTES, total - at);
        const more = at + n < total;
        const answer = try chunkAnswer(out, src[at..][0..n], more, false);
        try std.testing.expect(answer.len + 128 <= BRIDGE_FRAME_MAX);
        try std.testing.expectEqual(more, jsonBoolField(answer, "more").?);
        try std.testing.expectEqual(false, jsonBoolField(answer, "bak").?);
        const b64 = jsonStringFieldRaw(answer, "b64").?;
        const len = try dec.calcSizeForSlice(b64);
        try dec.decode(back[at..][0..len], b64);
        at += len;
    }
    try std.testing.expectEqualSlices(u8, src, back);
}

test "a staged write refuses what it cannot finish, and frees what it drops" {
    // std.testing.allocator fails the test on a leak: every refusal below
    // has to hand its buffer back
    const gpa = std.testing.allocator;
    var stages: Stages = .{};
    defer stages.releaseAll(gpa);

    // over the limit, or nothing at all
    try std.testing.expectError(error.TooLarge, stages.claim(gpa, "t", "appdata:x", FILE_MAX_BYTES + 1, 0, 1));
    try std.testing.expectError(error.TooLarge, stages.claim(gpa, "t", "appdata:x", 0, 0, 1));
    // a name that is not a plain token
    try std.testing.expectError(error.BadChunk, stages.claim(gpa, "a/b", "appdata:x", 10, 0, 5));
    try std.testing.expectError(error.BadChunk, stages.claim(gpa, "", "appdata:x", 10, 0, 5));
    // a later piece of a transfer nobody opened
    try std.testing.expectError(error.StageLost, stages.claim(gpa, "t", "appdata:x", 10, 5, 5));

    // out of order: the transfer is dropped, not patched with a hole
    _ = try stages.claim(gpa, "t", "appdata:x", 10, 0, 4);
    try std.testing.expectError(error.StageLost, stages.claim(gpa, "t", "appdata:x", 10, 6, 4));
    try std.testing.expectError(error.StageLost, stages.claim(gpa, "t", "appdata:x", 10, 4, 4));

    // a piece aimed at another file, or claiming another size
    var got = try stages.claim(gpa, "t", "appdata:x", 10, 0, 4);
    got.stage.filled += 4;
    try std.testing.expectError(error.StageLost, stages.claim(gpa, "t", "appdata:y", 10, 4, 4));
    got = try stages.claim(gpa, "t", "appdata:x", 10, 0, 4);
    got.stage.filled += 4;
    try std.testing.expectError(error.StageLost, stages.claim(gpa, "t", "appdata:x", 11, 4, 4));
    // a piece running past the total
    got = try stages.claim(gpa, "t", "appdata:x", 10, 0, 4);
    got.stage.filled += 4;
    try std.testing.expectError(error.BadChunk, stages.claim(gpa, "t", "appdata:x", 10, 4, 7));

    // starting over at 0 replaces the transfer rather than adding a second
    got = try stages.claim(gpa, "t", "appdata:x", 10, 0, 4);
    got.stage.filled += 4;
    got = try stages.claim(gpa, "t", "appdata:x", 10, 0, 4);
    try std.testing.expectEqual(@as(usize, 0), got.stage.filled);
    var busy: usize = 0;
    for (&stages.slots) |*s| busy += @intFromBool(s.busy());
    try std.testing.expectEqual(@as(usize, 1), busy);

    // more transfers than slots: the oldest is evicted and answers StageLost
    var name_buf: [8]u8 = undefined;
    var i: usize = 0;
    while (i < STAGE_SLOTS) : (i += 1) {
        const name = try std.fmt.bufPrint(&name_buf, "n{d}", .{i});
        _ = try stages.claim(gpa, name, "appdata:x", 10, 0, 4);
    }
    try std.testing.expectError(error.StageLost, stages.claim(gpa, "t", "appdata:x", 10, 4, 4));
}

test "a piece's fields are read as numbers and flags, not as look-alike text" {
    const p = "{\"key\":\"offset\",\"path\":\"/Users/a/\\\"total\\\":9.pgn\",\"txn\":\"p1\",\"total\" : 1048576,\"offset\":524288,\"bak\":true}";
    try std.testing.expectEqual(@as(?usize, 1048576), jsonUintField(p, "total"));
    try std.testing.expectEqual(@as(?usize, 524288), jsonUintField(p, "offset"));
    try std.testing.expectEqual(@as(?bool, true), jsonBoolField(p, "bak"));
    try std.testing.expectEqual(@as(?usize, null), jsonUintField(p, "missing"));
    try std.testing.expectEqual(@as(?usize, null), jsonUintField("{\"offset\":-1}", "offset"));
    try std.testing.expectEqual(@as(?usize, null), jsonUintField("{\"offset\":\"5\"}", "offset"));
    try std.testing.expectEqual(@as(?bool, null), jsonBoolField("{\"bak\":1}", "bak"));
    // no fields at all is the pre-F3 one-piece shape
    try std.testing.expectEqual(@as(?usize, null), jsonUintField("{\"path\":\"/a\",\"b64\":\"AAAA\"}", "total"));
    // Codex on #85: a file name that spells a field is escaped inside its
    // string (every inner quote is \"), so it can never read as the field
    try std.testing.expectEqual(@as(?usize, null), jsonUintField("{\"path\":\"/tmp/\\\"offset\\\":1\"}", "offset"));
}

test "a field is the top level's, whatever came before it (v25.4)" {
    // review-25.3 §1: a nested object listed first no longer answers for it
    try std.testing.expectEqual(@as(?usize, 9), jsonUintField("{\"meta\":{\"offset\":0},\"offset\":9}", "offset"));
    try std.testing.expectEqual(@as(?usize, 9), jsonUintField("{\"list\":[{\"offset\":0},1,\"offset\"],\"offset\" : 9}", "offset"));
    try std.testing.expectEqual(@as(?usize, null), jsonUintField("{\"meta\":{\"offset\":0}}", "offset"));
    try std.testing.expectEqualStrings("https://github.com/o/r/releases/tag/v1", jsonStringFieldRaw("{\"author\":{\"html_url\":\"https://github.com/u\"},\"html_url\":\"https://github.com/o/r/releases/tag/v1\"}", "html_url").?);
    // a string holding `"key":` (escaped quotes, a backslash before the close) is skipped whole
    try std.testing.expectEqual(@as(?usize, 3), jsonUintField("{\"path\":\"C:\\\\x\\\\\",\"b\":\"\\\"total\\\":1\",\"total\":3}", "total"));
    // the order the sender wrote them in does not matter
    try std.testing.expectEqual(@as(?bool, true), jsonBoolField("{\"bak\":true,\"more\":false}", "bak"));
    try std.testing.expectEqual(@as(?bool, true), jsonBoolField("{\"more\":false,\"bak\":true}", "bak"));
    // not an object, or broken before the key: no field
    try std.testing.expectEqual(@as(?usize, null), jsonUintField("[\"offset\",1]", "offset"));
    try std.testing.expectEqual(@as(?usize, null), jsonUintField("{\"a\":\"unterminated,\"offset\":1", "offset"));
    try std.testing.expectEqual(@as(?usize, null), jsonUintField("", "offset"));
}

test "store keys are plain names that cannot leave the store" {
    for ([_][]const u8{ "save", "settings", "panelOpen", "meta", "selftest", "achievements", "a_b-c" }) |k| {
        try std.testing.expect(storeKeyValid(k));
    }
    for ([_][]const u8{ "", "../x", "a/b", "a\\b", ".bak", "save.json", "a b", "CON", "nul", "com1", "LPT9", "x" ** 33 }) |k| {
        try std.testing.expect(!storeKeyValid(k));
    }
    var buf: [STORE_KEY_MAX]u8 = undefined;
    try std.testing.expectEqualStrings("library", try requestKey("{\"key\":\"library\",\"b64\":\"AA==\"}", &buf));
    try std.testing.expectError(error.InvalidRequest, requestKey("{\"b64\":\"AA==\"}", &buf));
    try std.testing.expectError(error.InvalidRequest, requestKey("{\"key\":\"../chessboard\"}", &buf));
}

test "base64 survives the round trip the bridge puts it through" {
    const enc = std.base64.standard.Encoder;
    const dec = std.base64.standard.Decoder;
    // every remainder class of 3, since that is where base64 padding differs
    for ([_]usize{ 0, 1, 2, 3, 4, 5, 6, 1023, 1024, 1025 }) |n| {
        var src: [1025]u8 = undefined;
        for (src[0..n], 0..) |*b, i| b.* = @truncate(i * 31 + 7);
        var b64: [2048]u8 = undefined;
        const encoded = enc.encode(b64[0..enc.calcSize(n)], src[0..n]);
        var back: [1025]u8 = undefined;
        const dec_len = try dec.calcSizeForSlice(encoded);
        try std.testing.expectEqual(n, dec_len);
        try dec.decode(back[0..dec_len], encoded);
        try std.testing.expectEqualSlices(u8, src[0..n], back[0..dec_len]);
    }
}

test "a string value that spells a key's name does not hide the field (25.1)" {
    var buf: [64]u8 = undefined;
    try std.testing.expectEqualStrings("a.pgn", jsonStringField("{\"title\":\"name\",\"name\":\"a.pgn\"}", "name", &buf).?);
    try std.testing.expectEqualStrings("lichess", jsonStringField("{\"user\":\"site\", \"site\" : \"lichess\"}", "site", &buf).?);
    try std.testing.expect(jsonStringField("{\"user\":\"game\"}", "game", &buf) == null);
    try std.testing.expect(jsonStringField("{\"max\":20}", "max", &buf) == null);
}

test "jsonStringField unescapes what the page escaped" {
    var buf: [256]u8 = undefined;
    // a Windows path: JSON.stringify doubles every separator, and the handler
    // has to undo that before the filesystem ever sees it
    const win = "{\"path\":\"C:\\\\Users\\\\a b\\\\game.pgn\"}";
    try std.testing.expectEqualStrings(
        "C:\\Users\\a b\\game.pgn",
        jsonStringField(win, "path", &buf).?,
    );
    // a quote inside the value must not end the scan, and must come back bare
    try std.testing.expectEqualStrings(
        "he said \"hi\"",
        jsonStringField("{\"path\":\"he said \\\"hi\\\"\"}", "path", &buf).?,
    );
    // \u escapes, including the surrogate pair JSON.stringify emits for
    // anything past the BMP
    try std.testing.expectEqualStrings(
        "国际象棋",
        jsonStringField("{\"path\":\"\\u56fd\\u9645\\u8c61\\u68cb\"}", "path", &buf).?,
    );
    try std.testing.expectEqualStrings(
        "\u{1F600}",
        jsonStringField("{\"path\":\"\\ud83d\\ude00\"}", "path", &buf).?,
    );
    // malformed input fails the request rather than reaching the filesystem
    try std.testing.expect(jsonStringField("{\"path\":\"\\q\"}", "path", &buf) == null);
    try std.testing.expect(jsonStringField("{\"path\":\"\\ud83d\"}", "path", &buf) == null);
    // a value longer than the caller's buffer is refused, not truncated
    var tiny: [3]u8 = undefined;
    try std.testing.expect(jsonStringField("{\"path\":\"abcd\"}", "path", &tiny) == null);
}

test "an opened path crosses as a JSON string, whatever bytes it carries (v25.4)" {
    var buf: [64]u8 = undefined;
    var n: usize = 0;
    try std.testing.expect(jsonAppendName(&buf, &n, "C:\\Users\\a \"b\"\\g.pgn"));
    try std.testing.expectEqualStrings("\"C:\\\\Users\\\\a \\\"b\\\"\\\\g.pgn\"", buf[0..n]);
    // review-25.3 §1: a control byte is escaped, not refused (refusing it
    // failed takeOpenFiles on every later call)
    n = 0;
    try std.testing.expect(jsonAppendName(&buf, &n, "/a\x01b.pgn"));
    try std.testing.expectEqualStrings("\"/a\\u0001b.pgn\"", buf[0..n]);
    // no room → refused whole, never a cut string
    var tiny: [4]u8 = undefined;
    var m: usize = 0;
    try std.testing.expect(!jsonAppendName(&tiny, &m, "abcdef"));
}

test "the issued-path table remembers what it was given, FIFO, bounded" {
    var table: IssuedPaths = .{};
    try std.testing.expect(!table.contains("/Users/a/g.pgn"));
    table.add("/Users/a/g.pgn");
    try std.testing.expect(table.contains("/Users/a/g.pgn"));
    try std.testing.expect(!table.contains("/Users/a/g.pgn2"));
    // a duplicate does not take a slot
    table.add("/Users/a/g.pgn");
    try std.testing.expectEqual(@as(usize, 1), table.next);
    // fill it past the bound: the first entry is the one forgotten
    var name_buf: [64]u8 = undefined;
    var i: usize = 0;
    while (i < ISSUED_MAX) : (i += 1) {
        const name = try std.fmt.bufPrint(&name_buf, "/Users/a/{d}.pgn", .{i});
        table.add(name);
    }
    try std.testing.expect(!table.contains("/Users/a/g.pgn"));
    try std.testing.expect(table.contains("/Users/a/0.pgn"));
    // over-long and empty are refused at the door
    const long = [_]u8{'x'} ** (ISSUED_PATH_MAX + 1);
    table.add(&long);
    try std.testing.expect(!table.contains(&long));
    try std.testing.expect(!table.contains(""));
}

test "an OS-opened document is a .pgn the user asked for, wherever it lives" {
    // 24.0: the places the drop rule refused, and a double-click comes from
    try std.testing.expect(openPathAllowed(false, "/Users/me/Library/Mobile Documents/com~apple~CloudDocs/棋谱/a.pgn"));
    try std.testing.expect(openPathAllowed(false, "/Users/me/Library/CloudStorage/Dropbox/a.PGN"));
    try std.testing.expect(openPathAllowed(false, "/Users/me/Library/Containers/com.apple.mail/Data/Library/Mail Downloads/1F2E/a.pgn"));
    try std.testing.expect(openPathAllowed(false, "/Users/Shared/a.pgn"));
    try std.testing.expect(openPathAllowed(true, "C:\\chess\\a.pgn"));
    try std.testing.expect(openPathAllowed(true, "C:\\Users\\me\\AppData\\Local\\Temp\\Temp1_games.zip\\a.pgn"));
    try std.testing.expect(openPathAllowed(true, "\\\\server\\share\\a.pgn"));
    try std.testing.expect(!openPathAllowed(true, "\\\\host@SSL\\DavWWWRoot\\a.pgn"));
    try std.testing.expect(!openPathAllowed(true, "C:\\x\\CON.pgn"));
    try std.testing.expect(!openPathAllowed(true, "C:\\COM1\\a.pgn"));
    try std.testing.expect(openPathAllowed(true, "C:\\x\\CONsole.pgn"));
    try std.testing.expect(openPathAllowed(false, "/Users/me/CON.pgn"));
    // only a .pgn, absolute, no dot component
    try std.testing.expect(!openPathAllowed(false, "/Users/me/.ssh/id_ed25519"));
    try std.testing.expect(!openPathAllowed(false, "/Users/me/Library/Keychains/login.keychain-db"));
    try std.testing.expect(!openPathAllowed(false, "/Users/me/.hidden/a.pgn"));
    try std.testing.expect(!openPathAllowed(false, "/Users/me/../other/a.pgn"));
    try std.testing.expect(!openPathAllowed(false, "a.pgn"));
    try std.testing.expect(!openPathAllowed(false, "/Users/me/a.pgn.json"));
    try std.testing.expect(!openPathAllowed(false, "/Users/me/a\x00.pgn"));
    try std.testing.expect(!openPathAllowed(true, "\\\\?\\C:\\a.pgn"));
    try std.testing.expect(!openPathAllowed(true, "chess\\a.pgn"));
    try std.testing.expect(!openPathAllowed(true, "C:\\x\\a.txt:s.pgn"));
    try std.testing.expect(!openPathAllowed(true, "\\\\server\\share\\a.txt:s.pgn"));
    // 31.0 (P3): a line break is a second line in the open queue — never in a path
    try std.testing.expect(!openPathAllowed(false, "/Users/me/a\nb.pgn"));
    try std.testing.expect(!openPathAllowed(true, "C:\\x\\a\r.pgn"));
    try std.testing.expect(!openPathAllowed(false, "/Users/me/a\x7f.pgn"));
    // the pending list keeps what the rule allows, up to its size
    var pend: PendingOpen = .{};
    pend.add(false, "/Users/me/.ssh/x.pgn");
    pend.add(false, "/Users/me/Desktop/a.pgn");
    try std.testing.expectEqual(@as(usize, 1), pend.count);
    for (0..PENDING_OPEN_MAX + 3) |_| pend.add(false, "/Users/me/Desktop/b.pgn");
    try std.testing.expectEqual(@as(usize, PENDING_OPEN_MAX), pend.count);
}

test "31.0: --moves= with the 600 moves a link may carry fits, percent-encoded; the flags are found" {
    var moves: [600 * 8 + 8]u8 = undefined;
    var n: usize = 0;
    @memcpy(moves[0..8], "--moves=");
    n = 8;
    // 300 knight shuffles, "Nf3 Nf6 Ng1 Ng8 ", seven bytes a move at worst once encoded
    for (0..150) |_| {
        const l = "Nf3 Nf6 Ng1 Ng8 ";
        @memcpy(moves[n..][0..l.len], l);
        n += l.len;
    }
    var buf: [LINK_MAX]u8 = undefined;
    const args = [_][]const u8{ "--fen=rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1", moves[0..n] };
    const link = launchLink(&buf, &args) orelse return error.TestUnexpectedResult;
    try std.testing.expect(link.len > 2048 and linkAllowed(link));
    try std.testing.expect(hasLinkFlag(&args));
    try std.testing.expect(!hasLinkFlag(&[_][]const u8{ "--pgn=a.pgn", "--moves=", "game.pgn" }));
}

test "30.0: a chessboard: link is text for the page, and launch flags make one" {
    try std.testing.expect(isLink("chessboard://open?fen=x"));
    try std.testing.expect(isLink("ChessBoard:open"));
    try std.testing.expect(!isLink("/Users/me/a.pgn"));
    try std.testing.expect(linkAllowed("chessboard://open?moves=e4%20e5"));
    try std.testing.expect(!linkAllowed("chessboard:"));
    try std.testing.expect(!linkAllowed("chessboard://open?moves=e4 e5"));
    try std.testing.expect(!linkAllowed("chessboard://open?x=\n"));
    try std.testing.expect(!linkAllowed("chessboard://open?x=\xe4"));
    try std.testing.expect(!linkAllowed("https://example.com/"));
    var big: [LINK_MAX + 1]u8 = undefined;
    @memcpy(big[0..LINK_SCHEME.len], LINK_SCHEME);
    @memset(big[LINK_SCHEME.len..], 'a');
    try std.testing.expect(!linkAllowed(&big));
    try std.testing.expect(linkAllowed(big[0..LINK_MAX]));

    // links and files share the pending list's add, each to its own side
    var pend: PendingOpen = .{};
    pend.add(false, "chessboard://open?ply=3");
    pend.add(false, "/Users/me/Desktop/a.pgn");
    pend.add(false, "chessboard://open?bad link");
    try std.testing.expectEqual(@as(usize, 1), pend.count);
    try std.testing.expectEqual(@as(usize, 1), pend.link_count);
    try std.testing.expectEqualStrings("chessboard://open?ply=3", pend.links[0][0..pend.link_lens[0]]);
    for (0..PENDING_LINK_MAX + 2) |_| pend.addLink("chessboard:x");
    try std.testing.expectEqual(@as(usize, PENDING_LINK_MAX), pend.link_count);

    var buf: [LINK_MAX]u8 = undefined;
    const fen = "--fen=rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1";
    const link = launchLink(&buf, &.{ "chessboard.exe", fen, "--ply=1", "--view=board", "--unknown=1", "game.pgn" }).?;
    try std.testing.expectEqualStrings("chessboard://open?fen=rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR%20b%20KQkq%20-%200%201&ply=1&view=board", link);
    try std.testing.expect(linkAllowed(link));
    try std.testing.expectEqualStrings("chessboard://open?moves=e4%20e5%20Nf3&arrows=g1f3%3Ag", launchLink(&buf, &.{ "--moves=e4 e5 Nf3", "--arrows=g1f3:g" }).?);
    try std.testing.expect(launchLink(&buf, &.{ "game.pgn", "--pgn=a.pgn", "--fen=" }) == null);
    var tiny: [24]u8 = undefined;
    try std.testing.expect(launchLink(&tiny, &.{"--moves=e4 e5 Nf3 Nc6 Bb5"}) == null);
    try std.testing.expectEqualStrings("C:\\g\\a.pgn", launchPgnFlag("--pgn=C:\\g\\a.pgn").?);
    try std.testing.expect(launchPgnFlag("--pgn=") == null);
    try std.testing.expect(launchPgnFlag("a.pgn") == null);
}

test "a dropped or OS-opened path is issued only when it is a user's file, not the system's" {
    const mac: PathPolicy = .{ .home = "/Users/me", .appdata_dir = "/Users/me/Library/Application Support/Chessboard", .windows = false };
    // the ordinary case, spaces and CJK included
    try std.testing.expect(pathAllowed(mac, "/Users/me/Documents/我的 棋谱/game.pgn"));
    try std.testing.expect(pathAllowed(mac, "/Users/me/Desktop/a.pgn"));
    try std.testing.expect(pathAllowed(mac, "/Volumes/USB/games.pgn"));
    // our own data dir is the one thing under ~/Library that is fine
    try std.testing.expect(pathAllowed(mac, "/Users/me/Library/Application Support/Chessboard/profile/save.json"));
    // dotfiles, in any position
    try std.testing.expect(!pathAllowed(mac, "/Users/me/.ssh/id_ed25519"));
    try std.testing.expect(!pathAllowed(mac, "/Users/me/.config/x"));
    try std.testing.expect(!pathAllowed(mac, "/Users/me/.zshrc"));
    try std.testing.expect(!pathAllowed(mac, "/Users/me/Documents/.hidden/a.pgn"));
    // `..` is refused, not resolved — no dialog returns one
    try std.testing.expect(!pathAllowed(mac, "/Users/me/Documents/../.ssh/id_ed25519"));
    try std.testing.expect(!pathAllowed(mac, "/Users/me/./a.pgn"));
    // ~/Library, case games included; the app bundle; the system
    try std.testing.expect(!pathAllowed(mac, "/Users/me/Library/Keychains/login.keychain-db"));
    try std.testing.expect(!pathAllowed(mac, "/Users/me/LIBRARY/x"));
    // 30.0: a doubled separator after home is not a way past ~/Library
    try std.testing.expect(!pathAllowed(mac, "/Users/me//Library/Keychains/login.keychain-db"));
    try std.testing.expect(!pathAllowed(mac, "/Users/me///library/x"));
    try std.testing.expect(pathAllowed(mac, "/Users/me//Documents/a.pgn"));
    try std.testing.expect(!pathAllowed(mac, "/Users/me/Applications/Chessboard.app/Contents/Info.plist"));
    try std.testing.expect(!pathAllowed(mac, "/Applications/Chessboard.app/Contents/Resources/index.html"));
    try std.testing.expect(!pathAllowed(mac, "/etc/passwd"));
    try std.testing.expect(!pathAllowed(mac, "/Users/other/a.pgn"));
    try std.testing.expect(!pathAllowed(mac, "/Users/me"));
    try std.testing.expect(!pathAllowed(mac, "/Users/mee/a.pgn"));
    // a mounted boot volume is not a way around the rules above
    try std.testing.expect(!pathAllowed(mac, "/Volumes/Macintosh HD/Users/me/Library/x"));
    try std.testing.expect(!pathAllowed(mac, "/Volumes/Macintosh HD/Applications/x.app/a"));
    // not absolute, not a path
    try std.testing.expect(!pathAllowed(mac, "Documents/a.pgn"));
    try std.testing.expect(!pathAllowed(mac, ""));
    try std.testing.expect(!pathAllowed(mac, "/Users/me/a\x00.pgn"));

    const win: PathPolicy = .{ .home = "C:\\Users\\me", .appdata_dir = "C:\\Users\\me\\AppData\\Roaming\\Chessboard", .windows = true };
    try std.testing.expect(pathAllowed(win, "C:\\Users\\me\\Desktop\\a.pgn"));
    try std.testing.expect(pathAllowed(win, "c:\\users\\me\\Documents\\a.pgn"));
    try std.testing.expect(pathAllowed(win, "D:\\games\\a.pgn"));
    try std.testing.expect(pathAllowed(win, "C:\\Users\\me\\AppData\\Roaming\\Chessboard\\profile\\save.json"));
    try std.testing.expect(!pathAllowed(win, "C:\\Users\\me\\AppData\\Local\\x"));
    try std.testing.expect(!pathAllowed(win, "C:\\Users\\me\\appdata\\Roaming\\x"));
    try std.testing.expect(!pathAllowed(win, "C:\\Users\\me\\\\AppData\\Local\\x"));
    try std.testing.expect(!pathAllowed(win, "C:\\Users\\me/\\AppData\\Local\\x"));
    try std.testing.expect(!pathAllowed(win, "C:\\Windows\\System32\\config\\SAM"));
    try std.testing.expect(!pathAllowed(win, "C:\\Program Files\\x"));
    try std.testing.expect(!pathAllowed(win, "D:\\Windows\\x"));
    try std.testing.expect(!pathAllowed(win, "C:\\Users\\me\\.ssh\\id_ed25519"));
    try std.testing.expect(!pathAllowed(win, "\\\\server\\share\\a.pgn"));
    try std.testing.expect(!pathAllowed(win, "Desktop\\a.pgn"));

    // no home known: only removable volumes remain
    const homeless: PathPolicy = .{ .home = "", .appdata_dir = "", .windows = false };
    try std.testing.expect(!pathAllowed(homeless, "/Users/me/a.pgn"));
    try std.testing.expect(pathAllowed(homeless, "/Volumes/USB/a.pgn"));
}

test "30.0: a commit that fails leaves no tmp file behind, one that works leaves only the data and .bak" {
    const io = std.testing.io;
    var tmp = std.testing.tmpDir(.{});
    defer tmp.cleanup();
    var root_buf: [1024]u8 = undefined;
    const root_len = try tmp.dir.realPath(io, &root_buf);
    const root = root_buf[0..root_len];
    var b1: [1200]u8 = undefined;
    var b2: [1200]u8 = undefined;
    var b3: [1200]u8 = undefined;
    const main_path = try std.fmt.bufPrint(&b1, "{s}/k.json", .{root});
    const tmp_path = try std.fmt.bufPrint(&b2, "{s}/k.json.tmp.1.0", .{root});
    const bak_path = try std.fmt.bufPrint(&b3, "{s}/k.json.bak", .{root});

    try commitFile(io, tmp_path, main_path, bak_path, "one");
    try commitFile(io, tmp_path, main_path, bak_path, "two");
    var read_buf: [16]u8 = undefined;
    try std.testing.expectEqualStrings("two", try tmp.dir.readFile(io, "k.json", &read_buf));
    try std.testing.expectEqualStrings("one", try tmp.dir.readFile(io, "k.json.bak", &read_buf));
    try std.testing.expectError(error.FileNotFound, tmp.dir.access(io, "k.json.tmp.1.0", .{}));

    // the .bak step fails: a non-empty directory where the .bak goes
    try tmp.dir.deleteFile(io, "k.json.bak");
    try tmp.dir.createDirPath(io, "k.json.bak/held");
    try std.testing.expectError(error.HandlerFailed, commitFile(io, tmp_path, main_path, bak_path, "three"));
    try std.testing.expectError(error.FileNotFound, tmp.dir.access(io, "k.json.tmp.1.0", .{}));
    try std.testing.expectEqualStrings("two", try tmp.dir.readFile(io, "k.json", &read_buf));
}
