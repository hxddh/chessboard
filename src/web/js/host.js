/**
 * Host port: Native SDK bridge + localStorage (no game rules).
 */
// `global` here means the real global object: `zero` is injected by the
// Native SDK WebView, so it can only ever be read from there.
const global = typeof window !== "undefined" ? window : globalThis;
  function hasZero() {
    return typeof global.zero === "object" && global.zero != null;
  }

  // ---- bytes over the bridge (v8-0-plan F3) --------------------------------
  //
  // Everything the native side reads or writes rides as base64 in a JSON
  // frame, and the SDK caps one frame at 1 MiB each way (0.10.1:
  // bridge.max_message_bytes / max_result_bytes). So a transfer is cut into
  // pieces of CHUNK raw bytes — main.zig's CHUNK_BYTES, whose base64 plus the
  // envelope fits a frame — and anything larger than one piece goes as
  // several: a write as {txn, total, offset, b64} pieces the native side
  // stages and commits once the last one is in, a read as {offset} requests
  // answered {b64, more}. One piece is sent exactly as before (no txn), which
  // is also what every earlier shell understood.
  const CHUNK = 512 * 1024;
  /** main.zig FILE_MAX_BYTES: the largest file either direction carries. */
  const FILE_MAX = 16 * 1024 * 1024;
  /**
   * main.zig USER_FILE_MAX_BYTES: what 导入全部数据 may read (M5 review P2-3).
   * The export carries every library shard, and an analysed 80-ply game is
   * ~2.6 KB of JSON: 10,000 of them (library.js MAX_GAMES) are ~28 MB once
   * escaped into the export, past 16 MiB at ~5,500 games. 64 MiB is twice
   * the full library plus every other key. A PGN is still read to FILE_MAX.
   */
  const ALL_DATA_MAX = 64 * 1024 * 1024;

  /**
   * base64 of raw bytes, a slice at a time.
   *
   * It used to append one String.fromCharCode per byte to a growing string:
   * 2 MB took 80+ ms on the main thread, on every autosave. btoa over slices
   * of 3 × 8192 bytes does the same work in native code; every slice but the
   * last is a whole number of 3-byte groups, so the pieces join without
   * padding in between.
   */
  /**
   * v8-1-plan F3: `fn()`, and when a test has installed
   * `__persistProbe(name, ms)`, how long it took — so a long main-thread
   * slice after a bridge answer can be broken down on an engine that cannot
   * be profiled from here (WebKit in CI). Without the probe it is one call.
   */
  function timed(name, fn) {
    const probe = global.__persistProbe;
    if (typeof probe !== "function") return fn();
    const t = performance.now();
    try { return fn(); } finally { probe(name, performance.now() - t); }
  }

  function b64FromBytes(bytes) {
    let out = "";
    for (let i = 0; i < bytes.length; i += 24576) {
      out += btoa(String.fromCharCode.apply(null, bytes.subarray(i, i + 24576)));
    }
    return out;
  }

  function bytesFromB64(b64) {
    const bin = atob(typeof b64 === "string" ? b64 : String(b64));
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes;
  }

  function bytesToBase64(str) {
    return b64FromBytes(new TextEncoder().encode(str));
  }

  function base64ToString(b64) {
    return new TextDecoder().decode(bytesFromB64(b64));
  }

  let txnSeq = 0;
  /** A name for one chunked write, unique in this page ([A-Za-z0-9_-], ≤ 32). */
  function newTxn() {
    txnSeq = (txnSeq + 1) % 1e9;
    return "p" + Date.now().toString(36) + "-" + txnSeq.toString(36) + "-" + Math.floor(Math.random() * 1e9).toString(36);
  }

  /**
   * UTF-8 length of `s`, exactly what TextEncoder would produce (a lone
   * surrogate is U+FFFD, three bytes), without encoding it. The regex skips
   * the ASCII runs in native code: 1–2 ms for 2 MB of JSON, where a charCodeAt
   * loop over all of it is 5–10 ms.
   */
  function utf8Length(s) {
    let n = s.length;
    const wide = /[\u0080-\uffff]+/g;
    for (let m; (m = wide.exec(s));) {
      const u = m[0];
      for (let i = 0; i < u.length; i++) {
        const c = u.charCodeAt(i);
        if (c < 0x800) n += 1;
        else if (c >= 0xd800 && c <= 0xdbff && (u.charCodeAt(i + 1) & 0xfc00) === 0xdc00) { n += 2; i++; }
        else n += 2;
      }
    }
    return n;
  }

  /**
   * v8-1-plan F3: text for sendBytes, encoded a piece at a time.
   *
   * `new TextEncoder().encode(text)` of the whole 2 MB library header was
   * 7–10 ms on the main thread before the first piece could go, and that
   * piece's base64 came on top in the same task: 10–31 ms, the longest bridge
   * round trip of the first launch's mirror write (the F3 line is 16). Now
   * `total` is counted (utf8Length) and each piece is encodeInto'd when its
   * turn comes, TEXT_PIECE bytes at most. A piece may end a few bytes short,
   * where a character does not fit; main.zig stages any length at the offset
   * it has filled to, so the protocol is the one sendBytes always spoke.
   * 128 KiB rather than CHUNK: WebKit in CI read a 42 ms slice where
   * Chromium reads 4–9, and a piece is the unit one round trip holds.
   */
  const TEXT_PIECE = 128 * 1024;
  function textSource(text) {
    const s = String(text);
    const total = s.length * 3 <= CHUNK ? -1 : timed("utf8Length", () => utf8Length(s));
    // small enough for one frame: encoded whole, as before
    if (total <= CHUNK) return timed("encode", () => new TextEncoder().encode(s));
    const enc = new TextEncoder();
    const buf = new Uint8Array(TEXT_PIECE);
    let at = 0;   // chars consumed
    return {
      length: total,
      piece(offset) {
        if (offset === 0) at = 0;   // a retry starts over
        // cut before a high surrogate, so encodeInto never sees half a pair
        let end = Math.min(s.length, at + TEXT_PIECE);
        if (end < s.length && (s.charCodeAt(end - 1) & 0xfc00) === 0xd800) end--;
        const r = timed("encodeInto", () => enc.encodeInto(s.substring(at, end), buf));
        at += r.read;
        return buf.subarray(0, r.written);
      },
    };
  }

  /**
   * Send `bytes` through `call` (one bridge command), in pieces when they
   * would not fit one frame.
   * @param {(fields: object) => Promise<any>} call the invoke, command fixed
   * @param {object} fields what every piece carries besides the bytes
   * @param {Uint8Array|{length: number, piece: (offset: number) => Uint8Array}} bytes
   *   the bytes, or a textSource that encodes them piece by piece
   * @param {(last: boolean) => void} [onLast] called with true just before
   *   the last piece goes out — the call whose answer waits on whatever the
   *   native side does with the whole (chess.saveText: the dialog, v8-2-plan
   *   F5) — and with false when a lost stage sends it all again: the dialog
   *   is not coming yet after all (M1 评审)
   * @returns {Promise<any>} the answer to the last piece, or the first answer
   *   that was not "go on" (a refusal, or a shell that does not stage)
   */
  async function sendBytes(call, fields, bytes, onLast) {
    const beforeLast = onLast || (() => {});
    if (bytes.length <= CHUNK) { beforeLast(true); return call(Object.assign({}, fields, { b64: timed("base64", () => b64FromBytes(bytes)) })); }
    const pieceAt = typeof bytes.piece === "function" ? bytes.piece : (offset) => bytes.subarray(offset, offset + CHUNK);
    for (let attempt = 0; ; attempt++) {
      const txn = newTxn();
      let r = null;
      for (let offset = 0, n = 0; offset < bytes.length; offset += n) {
        // one slice encoded per bridge round trip, so no single task on the
        // main thread holds more than CHUNK bytes' worth of this
        const piece = pieceAt(offset);
        n = piece.length;
        if (!n) return { error: "encode" };   // cannot happen; never loop on it
        const b64 = timed("base64", () => b64FromBytes(piece));
        const last = offset + n >= bytes.length;
        if (last) beforeLast(true);
        r = await call(Object.assign({}, fields, { txn, total: bytes.length, offset, b64 }));
        if (last || (r && typeof r === "object" && r.ok === true && r.pending === true)) continue;
        // "done" before the last piece is a shell that ignored the staging
        // fields and wrote this one piece as the whole file: not saved
        if (r === true || (r && typeof r === "object" && r.ok === true)) r = { error: "not_staged" };
        break;
      }
      // Another transfer took this one's staging slot (main.zig keeps a few
      // at once; two windows saving together can use them up). Once more
      // from the top is enough — the other writer is not a loop.
      if (r && r.error === "stage_lost" && attempt === 0) { beforeLast(false); continue; }
      return r;
    }
  }

  /**
   * Read through `call`, following {more} until the whole content is in.
   * @returns {Promise<any>} the first answer, with `bytes` (Uint8Array) set to
   *   the whole content when it carried any; any other shape ({missing},
   *   {tooLarge}, an error, an older shell's bare string) exactly as it came
   */
  async function readBytes(call, fields, max) {
    const limit = max || FILE_MAX;
    const first = await call(fields);
    if (!first || typeof first !== "object" || typeof first.b64 !== "string") return first;
    const parts = [timed("unbase64", () => bytesFromB64(first.b64))];
    let size = parts[0].length;
    let r = first;
    while (r.more === true) {
      if (size > limit) throw fileTooLargeError(limit);
      // the .bak the first piece came from, if it did: the rest must too
      r = await call(Object.assign({}, fields, { offset: size }, first.bak === true ? { bak: true } : null));
      // a later piece refused is that refusal, as on the first: too large
      // keeps its own words, open_lost (the file changed underneath) is named
      if (r && typeof r === "object" && r.tooLarge) throw fileTooLargeError(r.limit);
      if (!r || typeof r !== "object" || typeof r.b64 !== "string") {
        throw new Error("chunked read broke off" + (r && typeof r.error === "string" ? ": " + r.error : ""));
      }
      const piece = timed("unbase64", () => bytesFromB64(r.b64));
      if (!piece.length && r.more === true) throw new Error("chunked read made no progress");
      parts.push(piece);
      size += piece.length;
    }
    let bytes = parts[0];
    if (parts.length > 1) {
      bytes = new Uint8Array(size);
      let at = 0;
      for (const p of parts) { bytes.set(p, at); at += p.length; }
    }
    return Object.assign({}, first, { bytes, more: false });
  }

  /**
   * `err.name` on the rejection for a path the native side never issued.
   *
   * v6-plan Q1.2: chess.readTextFile accepts only a path (23.0: chess.writeTextFile, unused, is gone)
   * the native side handed out in this process — one that was dropped on the
   * window, or one the OS opened; main.zig issues both itself (v8-0-plan F3).
   * The file dialogs no longer hand the page a path at all: they run in
   * main.zig (openPgn / saveText below, v8-1-plan N2), and the command the
   * page once used to have what they returned trusted is gone. A call site
   * that names a path from anywhere else gets this error, which is the point.
   */
  const UNISSUED_PATH = "UnissuedPathError";

  function unissuedPathError(path) {
    const e = new Error("path was not issued by the native side");
    e.name = UNISSUED_PATH;
    e.path = path;
    return e;
  }

  /** The refusal, if `r` is one; the old "true" / bare-string shapes pass. */
  function throwIfRefused(r, path) {
    if (r && typeof r === "object" && r.error === "unissued_path") throw unissuedPathError(path);
  }

  /**
   * `err.name` on the rejection you get when the native side refused a file
   * for being over its read limit. It is called out separately because "this
   * file is too big" and "this file is not a PGN" need different words on
   * screen, and the caller could not tell them apart while the bridge handed
   * back the first 256 KiB of an oversized file as if that were all of it.
   */
  const FILE_TOO_LARGE = "FileTooLargeError";

  function fileTooLargeError(limit) {
    const e = new Error("file too large");
    e.name = FILE_TOO_LARGE;
    e.limit = limit || 0;
    return e;
  }

  /**
   * 34.0: a file's bytes as text. UTF-8 unless they are not: a PGN written by
   * an older program is in the system's own code page, and 「王」 or "Müller" came
   * in as �, saved that way. High bytes in pairs are Chinese (GB18030); one at
   * a time between letters, Western (Windows-1252).
   */
  function decodeText(buf) {
    const b = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
    if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder("utf-16le").decode(b);
    if (b[0] === 0xfe && b[1] === 0xff) return new TextDecoder("utf-16be").decode(b);
    try { return new TextDecoder("utf-8", { fatal: true }).decode(b); } catch (_) { /* another encoding */ }
    let one = 0, pairs = 0;
    for (let i = 0; i < b.length;) {
      let n = 0;
      while (i + n < b.length && b[i + n] >= 0x80) n++;
      if (n === 1) one++; else pairs += n >> 1;
      i += n + 1;
    }
    try { return new TextDecoder(pairs > one ? "gb18030" : "windows-1252").decode(b); } catch (_) { return new TextDecoder().decode(b); }
  }

  /** @param {number} [max] the most to read: FILE_MAX, or ALL_DATA_MAX for 导入全部数据 */
  async function readTextFile(path, max) {
    if (!hasZero()) throw new Error("no bridge");
    const r = await readBytes((f) => global.zero.invoke("chess.readTextFile", f), { path: path }, max);
    // this used to be a bare base64 string, which had nowhere to put the
    // refusal; the old shape still reads fine.
    if (typeof r === "string") return base64ToString(r);
    if (!r || typeof r !== "object") throw new Error("bad read result");
    throwIfRefused(r, path);
    if (r.tooLarge) throw fileTooLargeError(r.limit);
    if (!r.bytes) throw new Error("bad read result");
    // decoded once, whole: a piece boundary can fall inside a UTF-8 sequence
    return decodeText(r.bytes);
  }

  /**
   * `err.name` for "this build has no file dialogs at all".
   *
   * Both dialog helpers used to answer `null` for that, and `null` is also how
   * the SDK says "the player pressed Cancel". Every call site read it the
   * second way, so on a build without `zero.dialogs` exporting a PGN said
   * 「已取消导出」 — no file, no error, and the blame on the player — while
   * 「打开」 did nothing at all, silently, with no toast and no fallback. The
   * comment further down says exactly this about `supports()`; the missing-API
   * case reaches the same place by a different road.
   *
   * Now it throws, which is what the call sites already handle: their catch
   * takes the browser path.
   */
  const NO_FILE_DIALOG = "NoFileDialogError";

  function noFileDialogError() {
    const e = new Error("file dialogs unavailable");
    e.name = NO_FILE_DIALOG;
    return e;
  }

  /**
   * An answer from chess.openPgn / chess.saveText that is not the file: the
   * platform has no dialog (the call site takes the browser's picker), or the
   * native side could not do it.
   */
  function throwIfDialogRefused(r, what) {
    if (!r || typeof r !== "object") throw new Error(what + ": bad result " + JSON.stringify(r));
    if (r.error === "no_dialog") throw noFileDialogError();
    if (r.tooLarge) throw fileTooLargeError(r.limit);
    if (typeof r.error === "string") throw new Error(what + " failed: " + r.error);
  }

  /**
   * v8-1-plan N2: the open dialog and the read, both in the native layer.
   *
   * Before v8-1-plan N2 the page opened the SDK's dialog, got a path, asked
   * the native side to trust it and then read it; now main.zig opens the
   * dialog and reads the file itself, and the page gets the text and the
   * file's name — never the path. A file past one bridge piece comes in
   * pieces asked for by the token the first answer carries.
   *
   * @param {{title?: string, max?: number, recent?: boolean}} [opts] `max`:
   *   FILE_MAX unless 导入全部数据 asks for ALL_DATA_MAX; `recent`: put the
   *   file on the OS's recent-documents list (a PGN, not a data file)
   * @returns {Promise<{name: string, text: string}|null>} null: cancelled
   */
  async function openPgn(opts) {
    if (!hasZero() || typeof global.zero.invoke !== "function") throw noFileDialogError();
    const o = opts || {};
    const max = o.max || FILE_MAX;
    const first = { title: String(o.title || ""), max, recent: !!o.recent };
    let token = 0;
    const r = await readBytes(async (f) => {
      if (!f.offset) {
        const a = await global.zero.invoke("chess.openPgn", first);
        if (a && typeof a.token === "number") token = a.token;
        return a;
      }
      return global.zero.invoke("chess.openPgn", { token, offset: f.offset });
    }, {}, max);
    if (r && r.cancelled === true) return null;
    throwIfDialogRefused(r, "open");
    if (!r.bytes) throw new Error("open: bad result");
    // decoded once, whole: a piece boundary can fall inside a UTF-8 sequence
    return { name: String(r.name || ""), text: decodeText(r.bytes) };
  }

  /**
   * v8-1-plan N2: the save dialog, the write and the reveal, in the native
   * layer. The bytes cross first (in pieces past CHUNK, like any write) and
   * main.zig shows the dialog once they are all there, suggesting `name`;
   * then it writes the file and shows it in its folder.
   *
   * @param {{title?: string, name: string, text?: string, b64?: string,
   *          recent?: boolean, onStaged?: (last: boolean) => void}} opts `b64` for bytes
   *   that are not text (the report PNG); `recent`: put the file on the
   *   recent-documents list; `onStaged(true)`: the bytes are all but across
   *   and the next call opens the dialog (v8-2-plan F5: 「正在准备…」 ends
   *   there); `onStaged(false)`: they are being sent again from the top
   * @returns {Promise<{name: string, revealed: boolean, path: string}|null>}
   *   null: cancelled. `path` is set only when the folder did not open — it
   *   is for the toast to say where the file went, and no command takes it.
   */
  async function saveText(opts) {
    if (!hasZero() || typeof global.zero.invoke !== "function") throw noFileDialogError();
    const bytes = typeof opts.b64 === "string" ? bytesFromB64(opts.b64) : textSource(opts.text);
    const r = await sendBytes((f) => global.zero.invoke("chess.saveText", f),
      { title: String(opts.title || ""), name: String(opts.name || ""), recent: !!opts.recent }, bytes, opts.onStaged);
    if (r && r.cancelled === true) return null;
    throwIfDialogRefused(r, "save");
    if (r.ok !== true) throw new Error("save: bad result " + JSON.stringify(r));
    return { name: String(r.name || opts.name || ""), revealed: r.revealed === true, path: String(r.path || "") };
  }

  /**
   * The self-test's `nativeIo` check (v8-1-plan N3): are chess.openPgn and
   * chess.saveText registered and callable here? `probe` answers at once,
   * without a dialog — nobody is there to close one.
   * @returns {Promise<{openPgn: any, saveText: any}>} each command's answer
   */
  async function probeFileCommands() {
    if (!hasZero() || typeof global.zero.invoke !== "function") throw new Error("no bridge");
    const ask = (cmd) => global.zero.invoke(cmd, { probe: true }).catch((err) => ({ error: String((err && err.message) || err) }));
    return { openPgn: await ask("chess.openPgn"), saveText: await ask("chess.saveText") };
  }

  // Deliberately NOT gated on supports(): the clipboard and the file dialogs
  // below have real browser fallbacks, and the call sites in app.js choose
  // between native and browser by asking hasZero(). Returning null from here
  // because the platform said no would read as "the player cancelled" and the
  // fallback would never run — the guard has to move to the call site first,
  // and that is a change with a real risk for a platform nobody has hit yet.

  async function writeClipboard(text) {
    if (hasZero() && global.zero.clipboard && global.zero.clipboard.writeText) {
      await global.zero.clipboard.writeText(text);
      return;
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
      return;
    }
    const ta = document.createElement("textarea");
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    try {
      if (!document.execCommand("copy")) throw new Error("copy failed");
    } finally {
      document.body.removeChild(ta);
    }
  }

  async function readClipboard() {
    if (hasZero() && global.zero.clipboard && global.zero.clipboard.readText) {
      const t = await global.zero.clipboard.readText();
      return t == null ? "" : String(t);
    }
    if (navigator.clipboard && navigator.clipboard.readText) {
      return await navigator.clipboard.readText();
    }
    throw new Error("clipboard read unavailable");
  }

  /**
   * Does the platform actually provide this capability?
   *
   * Until 1.16 every bridge call here guessed: `if (zero.os && zero.os.foo)`
   * proves the *method* exists, which it always does — the SDK ships one API
   * surface for every platform — and says nothing about whether the platform
   * behind it can do the thing. The SDK has a real query for this; use it, and
   * fall back to the old presence check only when the query itself is missing.
   *
   * Answers are cached: the set of things a platform can do does not change
   * while the app is running, and these sit on the path of ordinary actions
   * like opening a file.
   *
   * @param {string} feature an SDK platform-feature name, e.g. "notifications"
   * @param {boolean} [fallback] what to assume when the query is unavailable
   * @returns {Promise<boolean>}
   */
  const _features = new Map();
  async function supports(feature, fallback) {
    if (_features.has(feature)) return _features.get(feature);
    let ok = !!fallback;
    if (hasZero() && global.zero.platform && global.zero.platform.supports) {
      try { ok = !!(await global.zero.platform.supports({ feature: feature })); }
      catch (_) { ok = !!fallback; }
    }
    _features.set(feature, ok);
    return ok;
  }

  /**
   * The platform's own alert.
   *
   * Only worth reaching for where the in-page box is genuinely not enough:
   * something irreversible. A `.modal-bg` is a div — it can be scrolled past,
   * it shares the window with the thing it is asking about, and it looks like
   * the rest of the app, which is exactly wrong for the one question whose
   * answer cannot be taken back. A system alert is the platform's word for
   * "stop and read this", and it is the same word every other app uses.
   *
   * Returns "primary" / "secondary" / "tertiary", or null when this build has
   * no such dialog — null means *fall back*, not "cancelled". Getting that
   * wrong would turn a missing capability into a silently ignored button.
   *
   * @param {{style?: string, title?: string, message?: string,
   *          primaryButton?: string, secondaryButton?: string,
   *          tertiaryButton?: string}} opts
   * @returns {Promise<string|null>}
   */
  async function showMessage(opts) {
    if (!hasZero() || !global.zero.dialogs || !global.zero.dialogs.showMessage) return null;
    if (!(await supports("dialogs", false))) return null;
    try {
      const answer = await global.zero.dialogs.showMessage(opts || {});
      return typeof answer === "string" ? answer : null;
    } catch (_) { return null; }
  }

  /**
   * Remember a document the player opened, for the Dock menu / jump list.
   *
   * Best-effort by design: a recent-documents list is a courtesy, and a
   * platform that cannot offer one must not turn opening a PGN into an error.
   *
   * @param {string} path
   */
  async function addRecentDocument(path) {
    if (!path || !hasZero() || !global.zero.os || !global.zero.os.addRecentDocument) return;
    if (!(await supports("recent_documents", false))) return;
    try { await global.zero.os.addRecentDocument({ path: path }); } catch (_) {}
  }

  /** Forget every remembered document — paired with clearing local data. */
  async function clearRecentDocuments() {
    if (!hasZero() || !global.zero.os || !global.zero.os.clearRecentDocuments) return;
    if (!(await supports("recent_documents", false))) return;
    try { await global.zero.os.clearRecentDocuments(); } catch (_) {}
  }

  /**
   * A system notification, for work that finished while the app was in the
   * background. Never for anything the player is looking at — a toast is the
   * right answer when the window is in front.
   *
   * `id` and the action pair are 0.10.1 (7.0). `id` replaces an earlier
   * notification carrying the same one instead of stacking a new one beside
   * it, which is what a long job needs: analysing three hundred imported
   * games takes half an hour, and twenty progress notifications is not
   * progress, it is a mess. `actionLabel` + `actionCommand` put one button on
   * it that dispatches an ordinary app command — so "分析完成" can offer
   * "看诊断" rather than making the player find the page themselves.
   *
   * Both are dropped on an older shell: the fields are simply ignored there,
   * and the notification still shows. Nothing here branches on the SDK
   * version — a field the host does not know is not an error.
   *
   * @param {{title: string, body?: string, id?: string,
   *          actionLabel?: string, actionCommand?: string}} opts
   * @returns {Promise<boolean>} whether it was actually shown
   */
  async function notify(opts) {
    if (!opts || !opts.title) return false;
    if (!hasZero() || !global.zero.os || !global.zero.os.showNotification) return false;
    if (!(await supports("notifications", false))) return false;
    // the pair travels together or not at all — the SDK rejects a half of it
    const payload = { title: opts.title };
    if (opts.body) payload.body = opts.body;
    if (opts.id) payload.id = String(opts.id);
    if (opts.actionLabel && opts.actionCommand) {
      payload.actionLabel = String(opts.actionLabel);
      payload.actionCommand = String(opts.actionCommand);
    }
    try { return !!(await global.zero.os.showNotification(payload)); }
    catch (_) { return false; }
  }

  function storageGet(key) {
    try {
      return localStorage.getItem(key);
    } catch (_) {
      return null;
    }
  }

  function storageSet(key, value) {
    try {
      localStorage.setItem(key, value);
      return true;
    } catch (_) {
      return false;
    }
  }

  function storageRemove(key) {
    try {
      localStorage.removeItem(key);
    } catch (_) {}
  }

  /** The paths inside a drop:files / open:files payload, whichever shape. */
  function eventPaths(payload) {
    return normalizePaths(payload && payload.paths ? payload.paths : payload);
  }

  function onDropFiles(handler) {
    if (!hasZero() || typeof global.zero.on !== "function") return function () {};
    try {
      // v8-0-plan F3 (§6): main.zig issues a dropped path itself, from the
      // SDK's files_dropped event, before the page hears "drop:files" — the
      // page never asks for a path to be trusted (see UNISSUED_PATH)
      return global.zero.on("drop:files", function (payload) {
        return handler(payload);
      });
    } catch (_) {
      return function () {};
    }
  }

  /**
   * Documents the OS opened with this app — a double-clicked .pgn, once the
   * type is registered (scripts/add-pgn-doctype.sh / register-pgn.reg).
   *
   * 24.0: taken, not pushed. Through 23.0 this listened for an "open:files"
   * event that no SDK sends and nothing subscribed to, so a double-clicked
   * .pgn never opened (review-23.0 §2.1 P1). The native side now keeps what
   * it was asked to open (Windows: the launch arguments; macOS: Finder's
   * open-documents event) and chess.takeOpenFiles hands the paths over,
   * issued, once each. Asked at subscribe time (a launch with a file) and
   * whenever the window comes back to the front (a file opened while running).
   * @returns {function} unsubscribe
   */
  function onOpenFiles(handler) {
    if (!hasZero() || typeof global.zero.invoke !== "function") return function () {};
    let busy = false;
    async function take() {
      if (busy) return;
      busy = true;
      try {
        const r = await global.zero.invoke("chess.takeOpenFiles", {});
        const paths = r && Array.isArray(r.paths) ? r.paths.filter((p) => typeof p === "string" && p) : [];
        // 30.0: chessboard: links come the same way (bridge.zig), as text
        const links = r && Array.isArray(r.links) ? r.links.filter((l) => typeof l === "string" && l) : [];
        if (paths.length || links.length) await handler({ paths: paths, links: links });
      } catch (_) { /* an older shell without the command: nothing to open */ } finally { busy = false; }
    }
    take();
    // 25.0 (review-24.0 P4/P5): focus alone missed a document opened while the
    // window already had it (the Dock's recent files, a drop on the Dock icon,
    // a second launch on Windows) — so also every 1.5 s while the page is not
    // hidden, which covers coming back into view too. A local bridge round trip.
    const onFocus = function () { take(); };
    const tick = setInterval(function () { if (global.document.visibilityState !== "hidden") take(); }, 1500);
    if (typeof global.addEventListener === "function") global.addEventListener("focus", onFocus);
    return function () {
      if (typeof global.removeEventListener === "function") global.removeEventListener("focus", onFocus);
      clearInterval(tick);
    };
  }

  // ---- app data (v6-plan Q1.1) --------------------------------------------
  //
  // The per-user data directory (macOS ~/Library/Application Support/
  // Chessboard/, Windows %APPDATA%\Chessboard\). The page owns the contents;
  // the native side writes atomically (tmp → rename) and keeps the previous
  // copy as a .bak. Every wrapper answers null when there is no bridge (the
  // browser) or the platform gave no data directory, so persist.js can keep
  // localStorage alone.
  //
  // v8-0-plan F3: each file is one key of the per-key store
  // (profile/<key>.json) that persist.js mirrors into; every call names it.

  /**
   * @param {string} key a store key
   * @returns {Promise<{text: string, bak?: boolean}|{missing: true}|{empty: true}|null>}
   *   the file (with `bak` true when the native side had to fall back to
   *   its .bak), "no file yet", "the file is there and holds nothing" (6.1:
   *   damage, not a fresh install), or null when native storage is
   *   unavailable here. Throws FileTooLargeError when the file is over the
   *   native limit.
   */
  async function appdataRead(key) {
    if (!hasZero() || typeof global.zero.invoke !== "function") return null;
    let r;
    try { r = await readBytes((f) => global.zero.invoke("chess.appdataRead", f), { key: String(key) }); }
    catch (err) { if (err && err.name === FILE_TOO_LARGE) throw err; return null; }
    if (!r || typeof r !== "object") return null;
    if (r.missing) return { missing: true };
    if (r.empty) return { empty: true };
    if (r.tooLarge) throw fileTooLargeError(r.limit);
    if (r.error || !r.bytes) return null;
    return { text: timed("decode", () => new TextDecoder().decode(r.bytes)), bak: r.bak === true };
  }

  /**
   * @param {string} text
   * @param {string} key a store key
   * @returns {Promise<boolean|null>} true when written, null when native
   *   storage is unavailable here. Throws when the native side refused or
   *   failed the write — the caller must NOT treat that as saved.
   */
  async function appdataWrite(text, key) {
    if (!hasZero() || typeof global.zero.invoke !== "function") return null;
    const r = await sendBytes((f) => global.zero.invoke("chess.appdataWrite", f),
      { key: String(key) }, textSource(text));
    if (r && typeof r === "object") {
      if (r.ok) return true;
      if (r.tooLarge) throw fileTooLargeError(r.limit);
      if (r.error === "no_appdata_dir") return null;
      if (typeof r.error === "string") throw new Error("appdata write failed: " + r.error);
    }
    // any other answer is a shell that does not know the command (an older
    // build, a test double): no mirror, and not a failure of the profile
    return null;
  }

  /**
   * Run `fn` holding the per-key store's lock (Codex on #85). Two instances
   * of the app can share one store (a second launch on Windows shares the
   * WebView2 profile, and so its localStorage); a flush reads the manifest,
   * writes key files, commits and cleans up, and two of those interleaved
   * can drop each other's keys. Web Locks are held across every same-origin
   * page of one browser profile, so one whole flush runs at a time. Where
   * the API is missing (Safari before 15.4) there is no second instance to
   * share a store with in practice, and `fn` simply runs.
   * @template T @param {() => Promise<T>} fn @returns {Promise<T>}
   */
  function withStoreLock(fn) {
    const locks = global.navigator && global.navigator.locks;
    if (!locks || typeof locks.request !== "function") return fn();
    return locks.request("chessboard.store", () => fn());
  }

  /** @returns {Promise<string|null>} the data directory, for About */
  async function appdataPath() {
    if (!hasZero() || typeof global.zero.invoke !== "function") return null;
    try {
      const r = await global.zero.invoke("chess.appdataPath", {});
      return r && typeof r === "object" && typeof r.path === "string" ? r.path : null;
    } catch (_) { return null; }
  }

  /**
   * Tell the native shell which UI language the menus should use.
   *
   * The native side stores the choice for the next launch and relabels the bar
   * that stands (macOS since 29.0, Windows since 35.0: menus.zig). Where it
   * could not, the answer says so (`applied: false, restartRequired: true`)
   * and the caller should tell the player. null when there is no bridge.
   * @param {"zh"|"en"|"ja"} lang
   * @returns {Promise<{ok: boolean, applied: boolean, restartRequired: boolean}|null>}
   */
  async function setMenuLanguage(lang) {
    if (!hasZero() || typeof global.zero.invoke !== "function") return null;
    try {
      const r = await global.zero.invoke("chess.setMenuLanguage", { lang: String(lang) });
      return r && typeof r === "object" ? r : null;
    } catch (_) { return null; }
  }

  /** 29.0 M1: host OS ("mac" | "win" | "other"), updated from setChrome or navigator. */
  let hostOs = (() => {
    try {
      const p = (global.navigator && (global.navigator.userAgentData && global.navigator.userAgentData.platform || global.navigator.platform || global.navigator.userAgent)) || "";
      if (/mac/i.test(p)) return "mac";
      if (/win/i.test(p)) return "win";
    } catch (_) {}
    return "other";
  })();
  function os() { return hostOs; }

  /**
   * 11.0 W / 29.0 M1: tell the shell the theme is dark or light plus its
   * surface/ink/border hex colors (Mac window.backgroundColor; Win11 DWM
   * caption/text/border colors), and learn the inset shell state, haptic
   * capability, and native OS tag.
   * @param {boolean} dark
   * @param {{bg?: string, fg?: string, border?: string}} [colors]
   * @returns {Promise<"inset"|"full"|"none">}
   */
  async function setChrome(dark, colors) {
    if (!hasZero() || typeof global.zero.invoke !== "function") return "none";
    try {
      const payload = { dark: !!dark };
      if (colors && typeof colors === "object") {
        if (typeof colors.bg === "string" && colors.bg) payload.bg = colors.bg;
        if (typeof colors.fg === "string" && colors.fg) payload.fg = colors.fg;
        if (typeof colors.border === "string" && colors.border) payload.border = colors.border;
      }
      const r = await global.zero.invoke("chess.setChrome", payload);
      canHaptic = !!(r && typeof r === "object" && r.haptic === true);
      if (r && typeof r === "object" && (r.os === "mac" || r.os === "win" || r.os === "other")) {
        hostOs = r.os;
      }
      const c = r && typeof r === "object" ? r.chrome : null;
      return c === "inset" || c === "full" ? c : "none";
    } catch (_) { return "none"; }
  }

  /** 12.0 N: whether this shell can tap the trackpad — setChrome's answer says (macOS). */
  let canHaptic = false;
  function hasHaptic() { return canHaptic; }
  /** 12.0 N / 29.0 M1: tiered trackpad tap ("align" | "level" | "generic"). Fire and forget. */
  function haptic(kind) {
    if (!canHaptic || !hasZero() || typeof global.zero.invoke !== "function") return;
    try { Promise.resolve(global.zero.invoke("chess.haptic", kind ? { kind: String(kind) } : {})).catch(() => {}); } catch (_) {}
  }

  /**
   * Ask GitHub for the latest release. The native side returns the tag and
   * the release page; comparing that tag with this build's own version — and
   * deciding whether to say anything — is the page's job. Never called at
   * startup on its own; only from an explicit "check for updates".
   *
   * Races the bridge call against 10 s. Since v8-1-plan N1 the native side
   * keeps its own 8 s deadline (main.zig UPDATE_DEADLINE_MS) and answers
   * "timeout" itself; this is the backstop for a shell that never answers.
   * @returns {Promise<{tag: string, url: string}|{error: string}|null>} null
   *   when there is no bridge
   */
  async function checkUpdate() {
    if (!hasZero() || typeof global.zero.invoke !== "function") return null;
    const call = global.zero.invoke("chess.checkUpdate", {}).then(
      (r) => (r && typeof r === "object" ? r : { error: "bad_result" }),
      () => ({ error: "network" }),
    );
    const timeout = new Promise((resolve) => setTimeout(() => resolve({ error: "timeout" }), 10000));
    return Promise.race([call, timeout]);
  }

  /**
   * v8-0-plan C2: a player's recent games from Lichess or Chess.com, fetched
   * by the native side (main.zig fetchGames) — the page's CSP stays
   * connect-src 'self'. Called from the sync dialog's 同步 button, which
   * races it and reads the answer (sync-ui.js ask), and — v10-0-plan A1 —
   * from 分析一局 with `{site: "lichess", game: id}` for one game by its id.
   * @param {{site: string, user?: string, max?: number, game?: string}} p
   * @returns {Promise<any>} null when there is no bridge
   */
  function fetchGames(p) {
    if (!(hasZero() && typeof global.zero.invoke === "function")) return Promise.resolve(null);
    return global.zero.invoke("chess.fetchGames", p).then((r) => (r && typeof r.held === "number" ? readHeld(r) : r));
  }

  /**
   * 12.0 R: an answer too big for one frame (sync.zig PART_BYTES) is held
   * by the native side and read here in parts, a task apart, so no single
   * frame stops the page — 100 games in one frame held it for a second
   * (R6:frames). The parts join into the answer's own JSON text, and the
   * caller gets exactly the object one frame would have carried.
   */
  async function readHeld(r) {
    const parts = [];
    let from = 0;
    while (from < r.bytes) {
      const a = await global.zero.invoke("chess.fetchedPart", { ticket: r.held, from });
      if (!a || typeof a.part !== "string" || !(a.next > from)) return { error: "parse" };
      parts.push(a.part);
      from = a.next;
      await new Promise((go) => setTimeout(go, 0));
    }
    try { return JSON.parse(parts.join("")); } catch (_) { return { error: "parse" }; }
  }

  /**
   * v8-1-plan T4: how far the sync in flight has got — 已取到 k 局 (main.zig
   * fetchProgress; since N1 the fetch runs off the shell's loop, so this is
   * answered while it is out). null when the shell cannot say.
   * @returns {Promise<{busy: boolean, count: number}|null>}
   */
  function fetchProgress() {
    if (!hasZero() || typeof global.zero.invoke !== "function") return Promise.resolve(null);
    return global.zero.invoke("chess.fetchProgress", {}).then((r) => (r && typeof r === "object" ? r : null), () => null);
  }

  /**
   * 7.5 — whether the packaged app was launched with CHESS_SELFTEST=1 (see
   * main.zig). false everywhere else, including every browser and every
   * build without the command. v8-2-plan V1: the scenario's name instead of
   * true when main.zig names one (CHESS_SELFTEST_SCENARIO, selftest-scenarios.js).
   * @returns {Promise<boolean|string>}
   */
  async function selftestMode() {
    if (!hasZero() || typeof global.zero.invoke !== "function") return false;
    try {
      const r = await global.zero.invoke("chess.selftestMode", {});
      return !!(r && r.on === true) && (typeof r.scenario === "string" && r.scenario || true);
    } catch (_) { return false; }
  }

  /**
   * Hand the self-test's result to the native side, which writes it to
   * CHESS_SELFTEST_OUT and exits the process — this call does not return
   * when it works (in a scenario it does: v8-2-plan V1, main.zig).
   * @param {{ok: boolean}} report
   */
  async function selftestReport(report) {
    if (!hasZero() || typeof global.zero.invoke !== "function") return;
    try { await global.zero.invoke("chess.selftestReport", report); } catch (_) {}
  }

  /**
   * 26.0 H — the screenshot handshake (selftest-scenarios.js pages): the name
   * of the last shot the automation driver says it took, "" before the
   * first. null where there is no such answer: a browser, or any build or
   * launch that is not an automation self-test (main.zig refuses it there).
   * @returns {Promise<string|null>}
   */
  async function selftestAck() {
    if (!hasZero() || typeof global.zero.invoke !== "function") return null;
    try {
      const r = await global.zero.invoke("chess.selftestAck", {});
      return r && typeof r.shot === "string" ? r.shot : null;
    } catch (_) { return null; }
  }

  function onAppLifecycle(handlers) {
    if (!hasZero() || typeof global.zero.on !== "function") return;
    try {
      if (handlers.deactivate) global.zero.on("app:deactivate", handlers.deactivate);
      if (handlers.activate) global.zero.on("app:activate", handlers.activate);
      if (handlers.shortcut) global.zero.on("shortcut", handlers.shortcut);
    } catch (_) {}
  }

  /** Normalize drop / open:files path lists to string paths. */
  function normalizePaths(input) {
    if (!input) return [];
    const arr = Array.isArray(input) ? input : [input];
    return arr
      .map((p) => {
        if (typeof p === "string") return p;
        if (p && typeof p.path === "string") return p.path;
        if (p && typeof p === "object" && typeof p.toString === "function") {
          const s = p.toString();
          return s && s !== "[object Object]" ? s : "";
        }
        return "";
      })
      .filter(Boolean);
  }

  export const ChessHost = {
    hasZero,
    bytesToBase64,
    readTextFile,
    ALL_DATA_MAX,
    FILE_TOO_LARGE,
    NO_FILE_DIALOG,
    UNISSUED_PATH,
    openPgn,
    saveText,
    probeFileCommands,
    showMessage,
    supports,
    addRecentDocument,
    clearRecentDocuments,
    notify,
    writeClipboard,
    readClipboard,
    storageGet,
    storageSet,
    storageRemove,
    decodeText,
    onDropFiles,
    onOpenFiles,
    onAppLifecycle,
    normalizePaths,
    // v8-0-plan F3: one file of the per-key store (persist.js)
    appdataReadKey: (key) => appdataRead(key),
    appdataWriteKey: (key, text) => appdataWrite(text, key),
    withStoreLock,
    appdataPath,
    setMenuLanguage,
    setChrome,
    os,
    hasHaptic,
    haptic,
    checkUpdate,
    fetchGames,
    fetchProgress,
    selftestMode,
    selftestReport,
    selftestAck,
  };
