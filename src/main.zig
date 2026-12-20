const std = @import("std");
const builtin = @import("builtin");
const runner = @import("runner");
const native_sdk = @import("native_sdk");

pub const panic = std.debug.FullPanic(native_sdk.debug.capturePanic);

// v8-2-plan F2: this file is the entry and the wiring — App (the state every
// handler shares and what it hands the runner), onEvent / onStop and main().
// What the handlers do lives next to it, moved verbatim with their tests:
//   bridge.zig   the chess.* command table and the builtin-bridge grants, the
//                chunked transfer, issued paths (the trust model), the
//                appdata store and the self-test commands;
//   dialogs.zig  chess.openPgn / chess.saveText and the native file dialogs;
//   menus.zig    the menu language and what a menu command becomes for the page;
//   sync.zig     the async bridge, the update check and the Lichess /
//                Chess.com fetch.
// Each file names what it takes from the others in the `@import` lines at
// its top.

// The trusted origins live in app.zon (.security.navigation.allowed_origins).
// runner.manifestOrigins() reads them from there, so the bridge command
// policies below and the webview navigation policy can never disagree — this
// used to be a second hand-written copy sitting next to the manifest's.
// Called where it is used rather than bound to a container-level const: the
// runner fills a static buffer, so it is a runtime call, not a comptime one.

// The menu bar comes from app.zon (.menus) — runner.resolvedMenus() falls back
// to the manifest only when this call site leaves `.menus` null, so it is left
// unset below. It used to be `.menus = &.{}`, which reads like "no custom
// menus" but is a non-null zero-length slice: `self.menus orelse
// storage.fromManifest()` took the empty slice and the manifest's three menus
// never reached the Runtime. That is why 1.10 filling app.zon changed nothing
// visible, and why 1.18's ⌘⇧H fix landed on a wire that was never live.
// scripts/manifest-check.mjs now fails the build if this override comes back.
//
// 6.0 (Q1.6): for a non-Chinese UI language main.zig hands the runner a
// *localized copy* of the manifest menus (see localizedMenus) — a real slice
// built from app.zon, never an empty one. Chinese stays null → manifest.

const APP_COMMANDS = @import("bridge.zig").APP_COMMANDS;
const BUILTIN_COMMANDS = @import("bridge.zig").BUILTIN_COMMANDS;
const IssuedPaths = @import("bridge.zig").IssuedPaths;
const LANG_FILE = @import("bridge.zig").LANG_FILE;
/// 25.0: documents a later launch left for the one instance (Windows), one path a line
const OPEN_QUEUE = "open-queue.txt";
/// 25.1: what the queue holds at most — a hundred-odd paths; a launch past it is dropped
const OPEN_QUEUE_MAX: usize = 16 * 1024;
const PathPolicy = @import("bridge.zig").PathPolicy;
const SEP = @import("bridge.zig").SEP;
const STORE_DIR = @import("bridge.zig").STORE_DIR;
const Stages = @import("bridge.zig").Stages;
const PendingOpen = @import("bridge.zig").PendingOpen;
const ShotAck = @import("bridge.zig").ShotAck;
const issueDroppedPaths = @import("bridge.zig").issueDroppedPaths;
const Opened = @import("dialogs.zig").Opened;
const commandDetail = @import("menus.zig").commandDetail;
const languageTag = @import("menus.zig").languageTag;
const menuText = @import("menus.zig").menuText;
const windowTitleFor = @import("menus.zig").windowTitleFor;
const Pending = @import("sync.zig").Pending;

/// The page's directory, relative: what app.zon's .frontend.dist names and
/// what a dev run (or the macOS host, inside the .app) resolves.
const FRONTEND_DIST = "frontend/dist";

/// `<exe dir>\..\resources\frontend\dist`: where `native package --target
/// windows` puts the page relative to bin\chessboard.exe. Null when the exe
/// directory has no parent or the path does not fit.
fn packagedAssetRoot(buf: []u8, exe_dir: []const u8) ?[]const u8 {
    const base = std.fs.path.dirname(exe_dir) orelse return null;
    const sep = std.fs.path.sep;
    return std.fmt.bufPrint(buf, "{s}{c}resources{c}frontend{c}dist", .{ base, sep, sep, sep }) catch null;
}

/// The icon a dev run (and the macOS bundle) uses.
const ICON_PATH = "assets/icon.png";

/// `<exe dir>\..\resources\<name>`, beside the packaged page.
fn packagedResource(buf: []u8, exe_dir: []const u8, name: []const u8) ?[]const u8 {
    const base = std.fs.path.dirname(exe_dir) orelse return null;
    const sep = std.fs.path.sep;
    return std.fmt.bufPrint(buf, "{s}{c}resources{c}{s}", .{ base, sep, sep, name }) catch null;
}

/// v8-4-plan V1: the environment variable the WebView2 loader takes the user
/// data folder from when the caller names none — and SDK 0.10.1 names none
/// (webview2_host.cpp createChildWebView calls
/// CreateCoreWebView2EnvironmentWithOptions(nullptr, nullptr, nullptr, …)).
const WEBVIEW2_USER_DATA_ENV = "WEBVIEW2_USER_DATA_FOLDER";

/// v8-4-plan V1, the decision on its own so it can be tested off Windows: the
/// folder to put in WEBVIEW2_USER_DATA_FOLDER, or null to leave WebView2 on
/// its default (`<exe dir>\<exe name>.WebView2`). Only a non-writable exe
/// directory moves it, so no existing install — which works, so its exe
/// directory is writable — ever sees its WebView2 data change place. A value
/// someone already set is theirs; no %LOCALAPPDATA% leaves the default too.
fn webview2UserDataFallback(buf: []u8, exe_dir_writable: bool, already_set: bool, local_app_data: ?[]const u8) ?[]const u8 {
    if (exe_dir_writable or already_set) return null;
    const raw = local_app_data orelse return null;
    const base = std.mem.trimEnd(u8, raw, "\\/");
    if (base.len == 0) return null;
    return std.fmt.bufPrint(buf, "{s}\\Chessboard\\WebView2", .{base}) catch null;
}

/// v8-4-plan V1: whether a file can be created in `dir` — make one and delete
/// it. Any error counts as "no".
fn dirWritable(io: std.Io, dir: []const u8, unique: u32) bool {
    var buf: [4200]u8 = undefined;
    const probe = std.fmt.bufPrint(&buf, "{s}{c}.chessboard-write-probe-{d}", .{ dir, std.fs.path.sep, unique }) catch return false;
    var file = std.Io.Dir.createFileAbsolute(io, probe, .{}) catch return false;
    file.close(io);
    std.Io.Dir.deleteFileAbsolute(io, probe) catch {};
    return true;
}

/// The loader reads the process environment block, which std.process.Environ
/// only copies, so the variable goes in through kernel32 itself.
extern "kernel32" fn SetEnvironmentVariableW(name: [*:0]const u16, value: ?[*:0]const u16) callconv(.winapi) std.os.windows.BOOL;

pub const App = struct {
    env_map: *std.process.Environ.Map,
    io: std.Io,
    handlers: [APP_COMMANDS.len]native_sdk.BridgeHandler = undefined,
    async_handlers: [APP_COMMANDS.len]native_sdk.bridge.AsyncHandler = undefined,
    policies: [APP_COMMANDS.len]native_sdk.BridgeCommandPolicy = undefined,
    builtin_policies: [BUILTIN_COMMANDS.len]native_sdk.BridgeCommandPolicy = undefined,
    /// The per-user data directory, resolved once in main() from the
    /// environment — "" when the platform gave no home (then every appdata
    /// command answers {"error":"no_appdata_dir"} and the page keeps using
    /// localStorage). Slices into appdata_dir_buf, so App must not move after
    /// resolveAppDataDir() ran; main() keeps it in one place.
    appdata_dir_buf: [1024]u8 = undefined,
    appdata_dir: []const u8 = "",
    /// Where the WebView reads the page from. v8-3-plan V1 (8.2.1): SDK
    /// 0.10.1's WebView2 host joins a relative asset root to the process's
    /// current directory (webview2_host.cpp assetFilePath) — unlike the macOS
    /// host, which resolves it inside the .app — and `native package` puts
    /// the exe in Chessboard\bin with the page in Chessboard\resources. So a
    /// packaged Windows app started from Explorer (current directory bin\)
    /// found no page. main() points this at the packaged copy beside the exe
    /// when there is one; a dev run keeps the relative path. Slices into
    /// asset_root_buf, so App must not move after resolveAssetRoot() ran.
    asset_root_buf: [4096]u8 = undefined,
    asset_root: []const u8 = FRONTEND_DIST,
    /// The icon the platform shows on a notification (the update check's).
    /// v8-3-plan V2: on Windows the host loads it with LoadImageW(IMAGE_ICON)
    /// from a path joined to the current directory — "assets/icon.png" was
    /// never found there, and a PNG is no IMAGE_ICON — so notifications fell
    /// back to the system's generic icon. build-windows.yml ships icon.ico in
    /// resources\ and main() points this at it. Slices into icon_path_buf.
    icon_path_buf: [4096]u8 = undefined,
    icon_path: []const u8 = ICON_PATH,
    /// 6.1 — bumped per appdata write so each one gets its own tmp file name.
    appdata_seq: u32 = 0,
    /// Q1.2 — the paths the native side has issued to the page this process.
    issued: IssuedPaths = .{},
    /// 24.0 — documents the OS asked us to open, until the page takes them
    /// (bridge.zig chess.takeOpenFiles). Windows fills it from the launch
    /// arguments; macOS keeps its own queue in mac_chrome.m.
    pending_open: PendingOpen = .{},
    /// 26.0 H — the screenshot the automation driver last said it took
    /// (bridge.zig chess.selftestAck); empty outside an automation run.
    shot_ack: ShotAck = .{},
    /// v8-1-plan N2 — the Runtime, for the file dialogs chess.openPgn /
    /// chess.saveText open. A bridge handler is handed no Runtime, so
    /// runner.zig fills this in (RunOptions.runtime_slot) before the loop
    /// starts; null outside the runner (tests), which answers "no dialogs".
    runtime: ?*native_sdk.Runtime = null,
    /// v8-1-plan N2 — the file chess.openPgn is handing over in pieces.
    opened: Opened = .{},
    /// v8-1-plan N1 — the sync and the update check in flight, and what
    /// their threads have finished, waiting for the loop to answer it.
    pending: Pending = .{},
    /// v8-0-plan F3 — writes arriving in pieces, until their last piece.
    stages: Stages = .{},
    /// Q1.6 — localized copies of the manifest menus, when the launch
    /// language is not Chinese. Same storage shape as runner.MenuStorage.
    menu_storage: runner.MenuStorage = .{},
    menu_items: [native_sdk.platform.max_menu_items]native_sdk.MenuItem = undefined,
    menus: [native_sdk.platform.max_menus]native_sdk.Menu = undefined,

    fn app(self: *@This()) native_sdk.App {
        return .{
            .context = self,
            .name = "chessboard",
            .source = native_sdk.frontend.productionSource(.{ .dist = self.asset_root }),
            .source_fn = source,
            .event_fn = onEvent,
            .stop_fn = onStop,
        };
    }

    fn source(context: *anyopaque) anyerror!native_sdk.WebViewSource {
        const self: *@This() = @ptrCast(@alignCast(context));
        return native_sdk.frontend.sourceFromEnv(self.env_map, .{
            .dist = self.asset_root,
            .entry = "index.html",
        });
    }

    /// v8-3-plan V1 (8.2.1): see asset_root. Windows only — the macOS host
    /// already resolves the relative root inside the bundle.
    fn resolveAssetRoot(self: *@This()) void {
        if (builtin.os.tag != .windows) return;
        var exe_buf: [4096]u8 = undefined;
        const n = std.process.executableDirPath(self.io, &exe_buf) catch return;
        const root = packagedAssetRoot(&self.asset_root_buf, exe_buf[0..n]) orelse return;
        var probe_buf: [4096]u8 = undefined;
        const probe = std.fmt.bufPrint(&probe_buf, "{s}{c}index.html", .{ root, std.fs.path.sep }) catch return;
        var file = std.Io.Dir.openFileAbsolute(self.io, probe, .{}) catch return;
        file.close(self.io);
        self.asset_root = root;
        // v8-3-plan V2: the notification icon, from the same resources folder
        const icon = packagedResource(&self.icon_path_buf, exe_buf[0..n], "icon.ico") orelse return;
        var icon_file = std.Io.Dir.openFileAbsolute(self.io, icon, .{}) catch return;
        icon_file.close(self.io);
        self.icon_path = icon;
    }

    /// v8-4-plan V1: WebView2 keeps its user data beside the exe unless told
    /// otherwise, so a copy unzipped where the user cannot write (Program
    /// Files) had nowhere to put it and the page could fail to come up. Then,
    /// and only then, point WEBVIEW2_USER_DATA_FOLDER at
    /// %LOCALAPPDATA%\Chessboard\WebView2 — before the runner starts and the
    /// SDK creates the WebView2 environment. Windows only; the app's own save
    /// file is in resolveAppDataDir's folder either way.
    fn resolveWebView2UserData(self: *@This()) void {
        if (builtin.os.tag != .windows) return;
        var exe_buf: [4096]u8 = undefined;
        const n = std.process.executableDirPath(self.io, &exe_buf) catch return;
        const writable = dirWritable(self.io, exe_buf[0..n], std.os.windows.GetCurrentProcessId());
        var folder_buf: [1100]u8 = undefined;
        const folder = webview2UserDataFallback(
            &folder_buf,
            writable,
            self.env_map.get(WEBVIEW2_USER_DATA_ENV) != null,
            self.env_map.get("LOCALAPPDATA"),
        ) orelse return;
        std.Io.Dir.cwd().createDirPath(self.io, folder) catch return;
        var wide: [1101]u16 = undefined;
        const len = std.unicode.wtf8ToWtf16Le(wide[0 .. wide.len - 1], folder) catch return;
        wide[len] = 0;
        _ = SetEnvironmentVariableW(std.unicode.wtf8ToWtf16LeStringLiteral(WEBVIEW2_USER_DATA_ENV), wide[0..len :0]);
    }

    pub fn bridge(self: *@This()) native_sdk.BridgeDispatcher {
        var sync_count: usize = 0;
        var async_count: usize = 0;
        for (APP_COMMANDS, 0..) |cmd, index| {
            // v8-1-plan N1: the SDK looks a command up in the async registry
            // first (runtime/flow.zig handleAsyncBridgeMessage) and checks the
            // same policy there, so both kinds share the one policy table
            if (cmd.async_fn) |invoke| {
                self.async_handlers[async_count] = .{ .name = cmd.name, .context = self, .invoke_fn = invoke };
                async_count += 1;
            } else {
                self.handlers[sync_count] = .{ .name = cmd.name, .context = self, .invoke_fn = cmd.invoke_fn.? };
                sync_count += 1;
            }
            self.policies[index] = .{
                .name = cmd.name,
                .origins = runner.manifestOrigins(),
            };
        }
        return .{
            .policy = .{
                .enabled = true,
                .commands = self.policies[0..],
            },
            .registry = .{ .handlers = self.handlers[0..sync_count] },
            .async_registry = .{ .handlers = self.async_handlers[0..async_count] },
        };
    }

    /// Same origins as the app's own commands — the manifest's, so the two
    /// policies and the navigation policy can never disagree.
    fn builtinBridge(self: *@This()) native_sdk.BridgePolicy {
        for (BUILTIN_COMMANDS, 0..) |name, index| {
            self.builtin_policies[index] = .{
                .name = name,
                .origins = runner.manifestOrigins(),
            };
        }
        return .{
            .enabled = true,
            .commands = self.builtin_policies[0..],
        };
    }

    /// Q1.1: where user data lives. The plan names the directories outright
    /// (macOS `~/Library/Application Support/Chessboard/`, Windows
    /// `%APPDATA%\Chessboard\`), so they are built from the environment here
    /// rather than borrowed from the SDK's window-state store — that one is
    /// keyed by bundle id and lives wherever the SDK decides, and the About
    /// panel has to be able to print a path a person can find.
    fn resolveAppDataDir(self: *@This()) void {
        self.appdata_dir = "";
        if (builtin.os.tag == .windows) {
            const base = self.env_map.get("APPDATA") orelse return;
            if (base.len == 0) return;
            self.appdata_dir = std.fmt.bufPrint(&self.appdata_dir_buf, "{s}\\Chessboard", .{base}) catch return;
        } else if (builtin.os.tag == .macos) {
            const home = self.env_map.get("HOME") orelse return;
            if (home.len == 0) return;
            self.appdata_dir = std.fmt.bufPrint(&self.appdata_dir_buf, "{s}/Library/Application Support/Chessboard", .{home}) catch return;
        } else {
            // Linux is not a shipped target (v6-plan §3); the XDG default keeps
            // the null/dev platform from writing into $HOME itself.
            const home = self.env_map.get("HOME") orelse return;
            if (home.len == 0) return;
            self.appdata_dir = std.fmt.bufPrint(&self.appdata_dir_buf, "{s}/.local/share/Chessboard", .{home}) catch return;
        }
    }

    /// `<appdata_dir><sep><name>`, or null when there is no data dir.
    pub fn appdataChild(self: *@This(), buf: []u8, name: []const u8) ?[]const u8 {
        if (self.appdata_dir.len == 0) return null;
        return std.fmt.bufPrint(buf, "{s}{s}{s}", .{ self.appdata_dir, SEP, name }) catch null;
    }

    /// v8-0-plan F3: `<appdata>/profile/<key>.json<suffix>` for a key of the
    /// per-key store. The key has passed storeKeyValid, so it cannot climb
    /// out of the directory.
    pub fn appdataFile(self: *@This(), buf: []u8, key: []const u8, suffix: []const u8) ?[]const u8 {
        if (self.appdata_dir.len == 0) return null;
        return std.fmt.bufPrint(buf, "{s}{s}{s}{s}{s}.json{s}", .{ self.appdata_dir, SEP, STORE_DIR, SEP, key, suffix }) catch null;
    }

    /// 24.0: the launch arguments that name a document to open (Windows; see main).
    fn noteLaunchArgs(self: *@This(), init: std.process.Init) void {
        const arena = init.arena.allocator();
        const args = init.minimal.args.toSlice(arena) catch return;
        if (args.len < 2) return;
        const cwd = std.process.currentPathAlloc(self.io, arena) catch "";
        var uri = false;
        for (args[1..]) |arg| {
            // 30.0: a chessboard: link as an argument (the protocol handler's
            // "%1"), and --pgn=<file> as a bare file; other flags make a link below
            if (@import("bridge.zig").isLink(arg)) {
                if (!@import("bridge.zig").linkAllowed(arg)) linkDiag("a chessboard: link that is too long or not plain ASCII was not opened", arg.len);
                self.pending_open.addLink(arg);
                uri = true;
                continue;
            }
            if (std.mem.startsWith(u8, arg, "--") and @import("bridge.zig").launchPgnFlag(arg) == null) continue;
            const file = @import("bridge.zig").launchPgnFlag(arg) orelse arg;
            self.pending_open.add(true, launchPathAbs(arena, cwd, file, true) orelse continue);
        }
        if (launchFlagsLink(arena, args[1..], uri)) |link| self.pending_open.addLink(link);
    }

    /// 25.0 (review-24.0 P5): another instance is open — leave this launch's
    /// documents in its queue and let it raise its window. A bare second
    /// launch (no document) leaves an empty line, which still raises it.
    ///
    /// 25.1 (review-25.0 §2): appended under the file's lock — two launches
    /// at once (Explorer opens a multi-selection one process per file) each
    /// wrote at the length they had read, over each other — and a path given
    /// relative to the launch's own directory (`chessboard.exe game.pgn` in a
    /// console) is made absolute here, where that directory is known.
    fn forwardLaunchArgs(self: *@This(), init: std.process.Init) void {
        var path_buf: [1200]u8 = undefined;
        const path = self.appdataChild(&path_buf, OPEN_QUEUE) orelse return;
        const arena = init.arena.allocator();
        const args = init.minimal.args.toSlice(arena) catch return;
        const cwd = std.process.currentPathAlloc(self.io, arena) catch "";
        var lines: std.ArrayList(u8) = .empty;
        const B = @import("bridge.zig");
        const rest = args[@min(1, args.len)..];
        for (rest) |arg| {
            // 30.0: links go through the queue as they are (linkAllowed: no
            // line break can be in one), and --pgn=<file> as its file
            if (B.isLink(arg)) {
                if (!B.linkAllowed(arg)) continue;
                lines.appendSlice(arena, arg) catch return;
                lines.append(arena, '\n') catch return;
                continue;
            }
            if (std.mem.startsWith(u8, arg, "--") and B.launchPgnFlag(arg) == null) continue;
            const abs = launchPathAbs(arena, cwd, B.launchPgnFlag(arg) orelse arg, true) orelse continue;
            if (!B.openPathAllowed(true, abs)) continue;
            lines.appendSlice(arena, abs) catch return;
            lines.append(arena, '\n') catch return;
        }
        var uri = false;
        for (rest) |arg| uri = uri or B.isLink(arg);
        if (launchFlagsLink(arena, rest, uri)) |link| {
            lines.appendSlice(arena, link) catch return;
            lines.append(arena, '\n') catch return;
        }
        if (lines.items.len == 0) lines.append(arena, '\n') catch return;
        // v25.4 (review-25.3 §1): the directory first. The running instance
        // creates it only when the page first saves, so a document opened
        // into a fresh install's window found no folder, the create below
        // failed, and the file was dropped without a word. Already there is
        // fine (createDirPath).
        @import("bridge.zig").fsMakePath(self.io, self.appdata_dir);
        var file = std.Io.Dir.createFileAbsolute(self.io, path, .{ .truncate = false, .lock = .exclusive }) catch return;
        defer file.close(self.io);
        const at = file.length(self.io) catch return;
        if (at + lines.items.len > OPEN_QUEUE_MAX) return;
        file.writePositionalAll(self.io, lines.items, at) catch return;
    }

    /// 25.0: the one instance takes what later launches left (chess.takeOpenFiles),
    /// and comes to the front for them.
    ///
    /// 25.1: under the same lock, never waited for (the page asks again in
    /// 1.5 s), and emptied rather than deleted — a launch appending between
    /// the read and the delete was lost. What does not fit the pending list
    /// stays in the file for the next take instead of being dropped.
    pub fn takeOpenQueue(self: *@This()) void {
        var path_buf: [1200]u8 = undefined;
        const path = self.appdataChild(&path_buf, OPEN_QUEUE) orelse return;
        var file = std.Io.Dir.openFileAbsolute(self.io, path, .{ .mode = .read_write, .lock = .exclusive, .lock_nonblocking = true }) catch return;
        defer file.close(self.io);
        var buf: [OPEN_QUEUE_MAX]u8 = undefined;
        const n = file.readPositionalAll(self.io, &buf, 0) catch return;
        if (n == 0) return;
        const rest = takeQueueLines(&self.pending_open, buf[0..n]);
        file.setLength(self.io, 0) catch return;
        if (rest.len > 0) file.writePositionalAll(self.io, rest, 0) catch {};
        if (comptime runner.win_shell) chess_win_raise();
    }

    pub fn pathPolicy(self: *@This()) PathPolicy {
        const home_var: []const u8 = if (builtin.os.tag == .windows) "USERPROFILE" else "HOME";
        return .{
            .home = self.env_map.get(home_var) orelse "",
            .appdata_dir = self.appdata_dir,
            .windows = builtin.os.tag == .windows,
        };
    }

    /// The language the page last saved through chess.setMenuLanguage. Read
    /// once, at launch: the menu bar is built before the page runs and the
    /// Runtime offers no rebuild.
    ///
    /// 22.0 F5: with nothing saved, the system's own interface language —
    /// through 21.0 this was always "zh", while the page's first run followed
    /// navigator.languages: an English or Japanese system got a translated
    /// page under a Chinese menu bar and the title 国际象棋.
    fn launchLanguage(self: *@This()) []const u8 {
        var path_buf: [1200]u8 = undefined;
        const path = self.appdataChild(&path_buf, LANG_FILE) orelse return systemLanguage();
        var file = std.Io.Dir.openFileAbsolute(self.io, path, .{}) catch return systemLanguage();
        defer file.close(self.io);
        var raw: [16]u8 = undefined;
        const n = file.readPositionalAll(self.io, &raw, 0) catch return systemLanguage();
        return languageTag(std.mem.trim(u8, raw[0..n], " \t\r\n")) orelse systemLanguage();
    }

    /// Q1.6: the manifest menus with their labels swapped for `lang`, or null
    /// for Chinese so the runner takes app.zon verbatim (null is the runner's
    /// "use the manifest" signal — see the comment at the top of this file).
    fn localizedMenus(self: *@This(), lang: []const u8) ?[]const native_sdk.Menu {
        if (std.mem.eql(u8, lang, "zh")) return null;
        const base = self.menu_storage.fromManifest();
        var item_index: usize = 0;
        for (base, 0..) |menu, menu_index| {
            const first_item = item_index;
            for (menu.items) |item| {
                var copy = item;
                copy.label = menuText(item.command, lang, item.label);
                self.menu_items[item_index] = copy;
                item_index += 1;
            }
            self.menus[menu_index] = .{
                .title = menuText(menu.title, lang, menu.title),
                .items = self.menu_items[first_item..item_index],
            };
        }
        return self.menus[0..base.len];
    }
};

/// 25.1 (review-25.0 §2): a document named on the command line, absolute.
/// Explorer passes full paths; a console launch passes what was typed, which
/// openPathAllowed refused as relative. Null for an empty argument.
pub fn launchPathAbs(alloc: std.mem.Allocator, cwd: []const u8, arg: []const u8, windows: bool) ?[]const u8 {
    if (arg.len == 0) return null;
    const abs = if (windows) std.fs.path.isAbsoluteWindows(arg) else std.fs.path.isAbsolutePosix(arg);
    if (abs or cwd.len == 0) return arg;
    return (if (windows) std.fs.path.resolveWindows(alloc, &.{ cwd, arg }) else std.fs.path.resolvePosix(alloc, &.{ cwd, arg })) catch null;
}

/// 25.1: the queue's lines into `pending`, while it has room; the lines
/// left over (a slice of `text`), to be written back for the next take.
/// 30.0: the launch arguments as plain slices (launchLink's type); empty
/// when there is no memory for the list, which only costs the link.
/// 31.0 (P2): the launch flags' link, or null — and why, on stderr, when the
/// flags were there. A position given both ways (`chessboard://open?…` and
/// `--fen=…`) is the link's: the URI is what the OS or the caller meant to
/// open, and two positions in one launch would open the second over the first.
fn launchFlagsLink(arena: std.mem.Allocator, args: []const [:0]const u8, uri: bool) ?[]const u8 {
    const B = @import("bridge.zig");
    const plain = plainArgs(arena, args);
    if (!B.hasLinkFlag(plain)) return null;
    if (uri) {
        linkDiag("--fen/--moves/--ply/--arrows/--view ignored: a chessboard: link was given too", 0);
        return null;
    }
    const buf = arena.alloc(u8, B.LINK_MAX) catch return null;
    return B.launchLink(buf, plain) orelse {
        linkDiag("the position from --fen/--moves/… does not fit a link (limit 8192 bytes, percent-encoded) and was not opened", 0);
        return null;
    };
}

fn linkDiag(msg: []const u8, len: usize) void {
    if (len > 0) std.debug.print("chessboard: {s} ({d} bytes)\n", .{ msg, len }) else std.debug.print("chessboard: {s}\n", .{msg});
}

fn plainArgs(alloc: std.mem.Allocator, args: []const [:0]const u8) []const []const u8 {
    const out = alloc.alloc([]const u8, args.len) catch return &.{};
    for (args, out) |a, *o| o.* = a;
    return out;
}

/// The open queue's lines into the pending list; what does not fit stays,
/// in order, compacted to the front of `text` (the slice returned).
///
/// 31.0 (P2): a full bucket holds back only its own kind. Files and links
/// have a list each (PENDING_OPEN_MAX, PENDING_LINK_MAX); the walk stopped at
/// the first line once either was full, so four links ahead of a file kept
/// that file waiting behind them however much room the file list had.
pub fn takeQueueLines(pending: *PendingOpen, text: []u8) []u8 {
    const B = @import("bridge.zig");
    var at: usize = 0;
    var kept: usize = 0;
    while (at < text.len) {
        const end = std.mem.indexOfScalarPos(u8, text, at, '\n') orelse text.len;
        const line = std.mem.trim(u8, text[at..end], " \r");
        const next = @min(text.len, end + 1);
        if (line.len > 0) {
            const full = if (B.isLink(line)) pending.link_count >= B.PENDING_LINK_MAX else pending.count >= B.PENDING_OPEN_MAX;
            if (full) {
                // kept starts at or before `at`: a forward copy never overruns what is still to be read
                const start = @intFromPtr(line.ptr) - @intFromPtr(text.ptr);
                std.mem.copyForwards(u8, text[kept..], text[start..][0..line.len]);
                kept += line.len;
                text[kept] = '\n';
                kept += 1;
            } else pending.add(true, line);
        }
        at = next;
    }
    return text[0..kept];
}

fn onEvent(context: *anyopaque, runtime: *native_sdk.Runtime, event: native_sdk.Event) anyerror!void {
    const self: *App = @ptrCast(@alignCast(context));
    switch (event) {
        // v8-1-plan N1: a worker called PlatformServices.wake_fn; the SDK
        // delivers the platform's `.wake` here as `.effects_wake`, on the loop
        // thread (runtime/flow.zig dispatchPlatformEvent), which is the one
        // thread that may answer the bridge
        .effects_wake => self.pending.drain(),
        .command => |cmd| {
            var buf: [256]u8 = undefined;
            const detail = commandDetail(&buf, cmd.name, cmd.window_id) catch return;
            const wid: native_sdk.WindowId = if (cmd.window_id == 0) 1 else cmd.window_id;
            runtime.emitWindowEvent(wid, "shortcut", detail) catch {};
        },
        else => {},
    }
    issueDroppedPaths(self, event);
}

/// v8-1-plan N1: the SDK's stop hook runs once, on the loop thread, before the
/// platform goes away (runtime/flow.zig run: "Teardown ordering contract").
/// After it no worker calls wake_fn, and what they still bring is dropped.
fn onStop(context: *anyopaque, runtime: *native_sdk.Runtime) anyerror!void {
    _ = runtime;
    const self: *App = @ptrCast(@alignCast(context));
    self.pending.close();
}

extern fn chess_mac_chrome_init() void;
extern fn chess_mac_ui_language() c_int;
extern fn chess_win_ui_language() c_int;
extern fn chess_win_claim_instance() c_int;
extern fn chess_win_allow_foreground() void;
extern fn chess_win_raise() void;
extern fn chess_win_wake_instance() void;

/// 22.0 F5: what the system shows its own interface in, as one of the three
/// menu languages. A shell with no window system of its own (the null
/// platform the tests run on) keeps app.zon's Chinese.
fn systemLanguage() []const u8 {
    var code: c_int = 0;
    if (comptime runner.mac_shell) code = chess_mac_ui_language();
    if (comptime runner.win_shell) code = chess_win_ui_language();
    return menuLanguageOf(code);
}

/// The code the native side answers with (0 zh, 1 en, 2 ja), as a menu language.
fn menuLanguageOf(code: c_int) []const u8 {
    return switch (code) {
        1 => "en",
        2 => "ja",
        else => "zh",
    };
}

test "the system language code maps onto the three menu languages" {
    try std.testing.expectEqualStrings("zh", menuLanguageOf(0));
    try std.testing.expectEqualStrings("en", menuLanguageOf(1));
    try std.testing.expectEqualStrings("ja", menuLanguageOf(2));
    try std.testing.expectEqualStrings("zh", menuLanguageOf(9));
}

pub fn main(init: std.process.Init) !void {
    var app_state = App{ .env_map = init.environ_map, .io = init.io };
    // Q1.1: the data dir, before anything can ask for it. Q1.6: the language
    // the page last chose decides the menu set and window title for this
    // launch (the Runtime builds the menu bar once, from what it is handed).
    app_state.resolveAppDataDir();
    app_state.resolveAssetRoot();
    // v8-4-plan V1: before the runner, which creates the WebView2 environment
    app_state.resolveWebView2UserData();
    // 24.0: a double-clicked .pgn reaches a Windows exe as its argument
    // (register-pgn.reg: "chessboard.exe" "%1"); kept for chess.takeOpenFiles
    // 25.0 (review-24.0 P5): …and only by the one instance; a later launch
    // hands its documents to that one and goes
    if (comptime runner.win_shell) {
        if (chess_win_claim_instance() == 0) {
            app_state.forwardLaunchArgs(init);
            chess_win_allow_foreground();
            // 25.1 (review-25.0 §2): a minimized window's page is hidden and
            // does not poll the queue, so its own raise never came; the
            // launch the user just made may bring it back itself
            chess_win_wake_instance();
            return;
        }
        app_state.noteLaunchArgs(init);
    }
    const lang = app_state.launchLanguage();
    // 11.0 W: the Mac's inset window shell — set up before the runner opens
    // its window (src/native/mac_chrome.m; build.zig compiles it on macOS only)
    if (comptime runner.mac_shell) chess_mac_chrome_init();
    const ran = runner.runWithOptions(app_state.app(), .{
        .app_name = windowTitleFor(lang),
        .window_title = windowTitleFor(lang),
        .bundle_id = "dev.hxddh.chessboard",
        .icon_path = app_state.icon_path,
        .js_window_api = true,
        .bridge = app_state.bridge(),
        .builtin_bridge = app_state.builtinBridge(),
        .menus = app_state.localizedMenus(lang),
        .runtime_slot = &app_state.runtime,
    }, init);
    // v8-1-plan N1: a sync or update check still on the network. Returning
    // would reach std.start's Io.Threaded.deinit while its thread is inside
    // that Io, so leave here instead — the answer has nobody to go to.
    if (app_state.pending.workersOut()) std.process.exit(if (ran) |_| 0 else |_| 1);
    return ran;
}

// `zig build test` roots the test binary at this file, and a test build never
// analyses `main` — but `appkit_host.m` is attached to the module and compiled
// regardless. That .m calls `native_sdk_update_verify_feed` / `_archive`, whose
// Zig exports sit behind a `comptime` block in the SDK's
// src/platform/macos/root.zig, reachable only through main → runner.run(). So
// the test link failed with two undefined symbols while `zig build` was fine.
//
// Forcing `main` is also what the SDK's own build does for the app module
// ("force semantic analysis of the app module", build/app.zig) — and it is
// what makes `zig build test` actually typecheck the whole app rather than
// only the files its test blocks happen to touch.
test "the whole app is semantically analysed by the test build" {
    _ = &main;
}

test {
    _ = @import("chrome.zig");
}

test "a document named on the command line is made absolute against the launch's directory (25.1)" {
    var arena_state = std.heap.ArenaAllocator.init(std.testing.allocator);
    defer arena_state.deinit();
    const a = arena_state.allocator();
    try std.testing.expectEqualStrings("C:\\games\\a.pgn", launchPathAbs(a, "C:\\games", "a.pgn", true).?);
    try std.testing.expectEqualStrings("C:\\x\\b.pgn", launchPathAbs(a, "C:\\games", "..\\x\\b.pgn", true).?);
    try std.testing.expectEqualStrings("D:\\y\\c.pgn", launchPathAbs(a, "C:\\games", "D:\\y\\c.pgn", true).?);
    try std.testing.expectEqualStrings("/home/me/d.pgn", launchPathAbs(a, "/home/me", "d.pgn", false).?);
    try std.testing.expect(launchPathAbs(a, "C:\\games", "", true) == null);
    // what it makes is still judged by the open rule: no climbing into a dot directory
    const hidden = launchPathAbs(a, "C:\\games", ".secret\\e.pgn", true).?;
    try std.testing.expect(!@import("bridge.zig").openPathAllowed(true, hidden));
    try std.testing.expect(@import("bridge.zig").openPathAllowed(true, launchPathAbs(a, "C:\\games", "a.pgn", true).?));
}

test "the open queue: taken while the pending list has room, the rest kept for the next take (25.1)" {
    const MAX = @import("bridge.zig").PENDING_OPEN_MAX;
    var text_buf: [2048]u8 = undefined;
    var n: usize = 0;
    // a bare launch's empty line, a refused path, then more documents than fit
    for ([_][]const u8{ "", "C:\\x\\.h\\no.pgn" }) |l| {
        @memcpy(text_buf[n..][0..l.len], l);
        n += l.len;
        text_buf[n] = '\n';
        n += 1;
    }
    for (0..MAX + 2) |i| {
        const l = std.fmt.bufPrint(text_buf[n..], "C:\\g\\{d}.pgn\r\n", .{i}) catch unreachable;
        n += l.len;
    }
    var pend: PendingOpen = .{};
    const rest = takeQueueLines(&pend, text_buf[0..n]);
    try std.testing.expectEqual(@as(usize, MAX), pend.count);
    try std.testing.expectEqualStrings("C:\\g\\0.pgn", pend.paths[0][0..pend.lens[0]]);
    try std.testing.expect(std.mem.startsWith(u8, rest, "C:\\g\\8.pgn\n"));
    // the next take gets them, in order
    pend.count = 0;
    try std.testing.expectEqual(@as(usize, 0), takeQueueLines(&pend, rest).len);
    try std.testing.expectEqual(@as(usize, 2), pend.count);
    try std.testing.expectEqualStrings("C:\\g\\9.pgn", pend.paths[1][0..pend.lens[1]]);
}

test "the open queue: a full link list does not hold back a file, nor a full file list a link (31.0)" {
    const B = @import("bridge.zig");
    var text_buf: [4096]u8 = undefined;
    var n: usize = 0;
    // more links than fit, then a file and another link behind them
    for (0..B.PENDING_LINK_MAX + 1) |i| {
        const l = std.fmt.bufPrint(text_buf[n..], "chessboard://open?moves=e{d}\n", .{i % 2 + 3}) catch unreachable;
        n += l.len;
    }
    for ([_][]const u8{ "C:\\g\\a.pgn\n", "chessboard://open?ply=1\n" }) |l| {
        @memcpy(text_buf[n..][0..l.len], l);
        n += l.len;
    }
    var pend: PendingOpen = .{};
    const rest = takeQueueLines(&pend, text_buf[0..n]);
    try std.testing.expectEqual(@as(usize, B.PENDING_LINK_MAX), pend.link_count);
    try std.testing.expectEqual(@as(usize, 1), pend.count);
    try std.testing.expectEqualStrings("C:\\g\\a.pgn", pend.paths[0][0..pend.lens[0]]);
    // the two links that did not fit wait, in order
    try std.testing.expectEqualStrings("chessboard://open?moves=e3\nchessboard://open?ply=1\n", rest);
}

test "the packaged page sits in resources beside bin (v8-3-plan V1)" {
    var buf: [256]u8 = undefined;
    const sep = std.fs.path.sep_str;
    const exe_dir = "C:" ++ sep ++ "Apps" ++ sep ++ "Chessboard" ++ sep ++ "bin";
    const root = packagedAssetRoot(&buf, exe_dir).?;
    try std.testing.expectEqualStrings("C:" ++ sep ++ "Apps" ++ sep ++ "Chessboard" ++ sep ++ "resources" ++ sep ++ "frontend" ++ sep ++ "dist", root);
    var small: [8]u8 = undefined;
    try std.testing.expect(packagedAssetRoot(&small, exe_dir) == null);
    try std.testing.expect(packagedAssetRoot(&buf, "bin") == null);
    const icon = packagedResource(&buf, exe_dir, "icon.ico").?;
    try std.testing.expectEqualStrings("C:" ++ sep ++ "Apps" ++ sep ++ "Chessboard" ++ sep ++ "resources" ++ sep ++ "icon.ico", icon);
}

test "WebView2 user data: a writable exe directory keeps the default (v8-4-plan V1)" {
    var buf: [256]u8 = undefined;
    try std.testing.expect(webview2UserDataFallback(&buf, true, false, "C:\\Users\\a\\AppData\\Local") == null);
}

test "WebView2 user data: a non-writable exe directory moves to %LOCALAPPDATA% (v8-4-plan V1)" {
    var buf: [256]u8 = undefined;
    try std.testing.expectEqualStrings(
        "C:\\Users\\a\\AppData\\Local\\Chessboard\\WebView2",
        webview2UserDataFallback(&buf, false, false, "C:\\Users\\a\\AppData\\Local").?,
    );
    // a trailing separator does not double up
    try std.testing.expectEqualStrings(
        "C:\\Users\\a\\AppData\\Local\\Chessboard\\WebView2",
        webview2UserDataFallback(&buf, false, false, "C:\\Users\\a\\AppData\\Local\\").?,
    );
    var small: [8]u8 = undefined;
    try std.testing.expect(webview2UserDataFallback(&small, false, false, "C:\\Users\\a\\AppData\\Local") == null);
}

test "WebView2 user data: a variable already set is left alone (v8-4-plan V1)" {
    var buf: [256]u8 = undefined;
    try std.testing.expect(webview2UserDataFallback(&buf, false, true, "C:\\Users\\a\\AppData\\Local") == null);
    try std.testing.expect(webview2UserDataFallback(&buf, true, true, "C:\\Users\\a\\AppData\\Local") == null);
}

test "WebView2 user data: no %LOCALAPPDATA% keeps the default (v8-4-plan V1)" {
    var buf: [256]u8 = undefined;
    try std.testing.expect(webview2UserDataFallback(&buf, false, false, null) == null);
    try std.testing.expect(webview2UserDataFallback(&buf, false, false, "") == null);
    try std.testing.expect(webview2UserDataFallback(&buf, false, false, "\\") == null);
}

test "the write probe tells a writable directory from a missing one (v8-4-plan V1)" {
    var tmp = std.testing.tmpDir(.{});
    defer tmp.cleanup();
    var path_buf: [4096]u8 = undefined;
    const n = try tmp.dir.realPath(std.testing.io, &path_buf);
    const dir = path_buf[0..n];
    try std.testing.expect(dirWritable(std.testing.io, dir, 1));
    // the probe file is gone again
    var probe_buf: [4200]u8 = undefined;
    const probe = try std.fmt.bufPrint(&probe_buf, "{s}{c}.chessboard-write-probe-1", .{ dir, std.fs.path.sep });
    try std.testing.expectError(error.FileNotFound, std.Io.Dir.openFileAbsolute(std.testing.io, probe, .{}));
    var missing_buf: [4200]u8 = undefined;
    const missing = try std.fmt.bufPrint(&missing_buf, "{s}{c}no-such-dir", .{ dir, std.fs.path.sep });
    try std.testing.expect(!dirWritable(std.testing.io, missing, 1));
}

test "an App starts on the relative page directory" {
    var env = std.process.Environ.Map.init(std.testing.allocator);
    defer env.deinit();
    var app_state = App{ .env_map = &env, .io = std.testing.io };
    try std.testing.expectEqualStrings(FRONTEND_DIST, app_state.asset_root);
    try std.testing.expectEqualStrings(ICON_PATH, app_state.icon_path);
    const src = try App.source(&app_state);
    try std.testing.expectEqualStrings(FRONTEND_DIST, src.asset_options.?.root_path);
}

test "production source uses frontend assets" {
    const source = native_sdk.frontend.productionSource(.{ .dist = "frontend/dist" });
    try std.testing.expectEqual(native_sdk.WebViewSourceKind.assets, source.kind);
    try std.testing.expectEqualStrings("frontend/dist", source.asset_options.?.root_path);
}
