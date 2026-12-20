/**
 * The native mirror and recovery (persist.js), on a fake host.
 *
 * Part of scripts/test-chess.mjs, which runs every module here in order.
 */
import { assert, ctx, loadModule, Chess } from "./harness.mjs";

export async function run() {
  // --- 6.0: the native mirror and recovery (v6-plan Q1.1), on a fake host
  {
    const { createPersist, KEYS } = await import("../../src/web/js/persist.js");
    const mem = () => {
      const m = new Map();
      return {
        m,
        storageGet: (k) => (m.has(k) ? m.get(k) : null),
        storageSet: (k, v) => { m.set(k, String(v)); return true; },
        storageRemove: (k) => { m.delete(k); },
        hasZero: () => true,
      };
    };
    // a host with a per-key store: `initial` is a profile document's JSON
    // (written as its key files and a manifest) or, when it is not one, the
    // manifest's text as it is; `file` reads the profile back as one document
    // (the manifest as it is when it does not parse), and `writes` counts
    // commits — manifest writes
    const withFile = (text) => {
      const h = mem();
      h.store = new Map();
      h.writes = 0;
      let initial = null;
      try { initial = text == null ? null : JSON.parse(text); } catch (_) { initial = null; }
      if (text != null && !(initial && initial.keys)) h.store.set("meta", text);
      else if (initial) {
        for (const [k, v] of Object.entries(initial.keys)) h.store.set(k, v);
        h.store.set("meta", JSON.stringify({ app: "chessboard", schema: initial.schema, writtenAt: initial.writtenAt,
          keys: Object.keys(initial.keys), files: Object.fromEntries(Object.keys(initial.keys).map((k) => [k, k])) }));
      }
      h.appdataReadKey = async (k) => (h.store.has(k) ? { text: h.store.get(k) } : { missing: true });
      h.appdataWriteKey = async (k, t) => { h.store.set(k, t); if (k === "meta") h.writes++; return true; };
      Object.defineProperty(h, "file", { get() {
        const raw = h.store.get("meta");
        let m = null;
        try { m = JSON.parse(raw); } catch (_) { return raw == null ? null : raw; }
        const keys = {};
        for (const k of m.keys) keys[k] = h.store.get(m.files[k]);
        return JSON.stringify({ app: m.app, schema: m.schema, writtenAt: m.writtenAt, keys });
      } });
      return h;
    };
    const tick = (ms) => new Promise((r) => setTimeout(r, ms));

    // 1. a write reaches the file, once, whole
    {
      const h = withFile(null);
      const P = createPersist(h, () => {});
      P.load();
      // 6.1: the mirror is gated on recover(); the boot path always reconciles
      // before it is allowed to write over the file (see scheduleMirror)
      await P.recover();
      P.set("settings", "{\"a\":1}");
      P.set("learn", "{\"b\":2}");
      await tick(600);
      const doc = JSON.parse(h.file);
      assert(h.writes === 1 && doc.keys.settings === "{\"a\":1}" && doc.keys.learn === "{\"b\":2}",
        "two writes in a burst become one mirror commit (" + h.writes + ")");
      assert(doc.app === "chessboard" && typeof doc.writtenAt === "number", "…stamped as ours");
      // 6.0 review: the mirror used to take its own Date.now() ~400ms after the
      // cache stamp, so every next launch read "file newer than cache" and
      // restored + reloaded a profile that was already in sync
      assert(String(doc.writtenAt) === h.m.get("chess.writtenAt"),
        "…with the cache's own revision stamp, not a later one (" + doc.writtenAt + " vs " + h.m.get("chess.writtenAt") + ")");
      const P2 = createPersist(h, () => {});
      P2.load();
      assert((await P2.recover()) === "kept", "…so a synchronized profile is kept on the next launch, not restored");
    }
    // 2. empty cache + a file = the file is restored
    {
      const h = withFile(JSON.stringify({ app: "chessboard", schema: 3, writtenAt: 5000,
        keys: { stats: "{\"v\":2,\"games\":[]}", learn: "{\"v\":1}" } }));
      const P = createPersist(h, () => {});
      P.load();
      assert(P.wasEmpty(), "the cache was empty");
      const r = await P.recover();
      assert(r === "restored", "recover() takes the file when the cache is empty (" + r + ")");
      assert(P.get("stats") === "{\"v\":2,\"games\":[]}" && h.m.get(KEYS.learn) === "{\"v\":1}",
        "…and every key in the file is back in storage");
    }
    // 3. a live cache newer than the file keeps the cache, and re-mirrors it
    {
      const h = withFile(JSON.stringify({ app: "chessboard", schema: 3, writtenAt: 5000, keys: { learn: "old" } }));
      h.m.set(KEYS.learn, "new"); h.m.set("chess.writtenAt", "9000");
      const P = createPersist(h, () => {});
      P.load();
      const r = await P.recover();
      assert(r === "kept" && P.get("learn") === "new", "a newer cache is kept over an older file (" + r + ")");
      await tick(600);
      assert(JSON.parse(h.file).keys.learn === "new", "…and the file is brought up to date");
    }
    // 4. a cache older than the file yields to it (data written on another launch that this cache missed)
    {
      const h = withFile(JSON.stringify({ app: "chessboard", schema: 3, writtenAt: 9000, keys: { learn: "file" } }));
      h.m.set(KEYS.learn, "cache"); h.m.set("chess.writtenAt", "5000");
      const P = createPersist(h, () => {});
      P.load();
      const r = await P.recover();
      assert(r === "restored" && P.get("learn") === "file", "an older cache yields to the file (" + r + ")");
    }
    // 5. export / restore round-trip and the failure latch
    {
      const h = withFile(null);
      let failed = null;
      const P = createPersist(h, (info) => { failed = info; });
      P.load();
      await P.recover();
      P.set("slots", "{\"v\":1}");
      const doc = P.exportAll();
      assert(doc.keys.slots === "{\"v\":1}" && P.isProfileDoc(doc), "exportAll() is a profile document");
      P.clearAll();
      assert(P.get("slots") == null, "clearAll() empties the cache");
      P.restoreAll(doc);
      assert(P.get("slots") === "{\"v\":1}", "restoreAll() brings it back");
      h.appdataWriteKey = async () => { throw new Error("disk full"); };
      P.set("slots", "x");
      await tick(600);
      assert(failed && failed.key === "appdata", "a refused mirror write latches the failure like a refused cache write");
    }
    // 6.1 — 7. the boot race: a cleared cache, an intact file, a slow read.
    // Before 6.1 the boot writes armed the 400ms mirror while recover() was
    // still in flight, so an empty profile reached the file first, recover()
    // then read back what it had just destroyed, and the user was told their
    // profile had been restored.
    {
      const good = JSON.stringify({ app: "chessboard", schema: 3, writtenAt: 9000,
        keys: { stats: "{\"v\":2,\"games\":[1]}", learn: "{\"v\":1,\"done\":1}" } });
      const h = withFile(good);
      const read = h.appdataReadKey;
      h.appdataReadKey = async (k) => { await tick(900); return read(k); };  // slower than MIRROR_DELAY
      const P = createPersist(h, () => {});
      P.load();
      const pending = P.recover();
      P.set("settings", "{\"fresh\":1}");   // what loadSettings/saveGame do on boot
      P.set("save", "{\"v\":1,\"pgn\":\"\"}");
      await tick(600);                      // the old mirror would have fired here
      assert(h.writes === 0, "no mirror write reaches the file before recover() has run (" + h.writes + ")");
      assert(JSON.parse(h.file).keys.stats === "{\"v\":2,\"games\":[1]}", "…so the good file is still the good file");
      const r = await pending;
      assert(r === "restored", "…and the file wins over the cache the boot just wrote (" + r + ")");
      assert(P.get("stats") === "{\"v\":2,\"games\":[1]}", "…with the real stats back in storage");
    }
    // 8. after a restore nothing may write again: the page is still standing on
    // its pre-restore state and is about to reload onto the new one
    {
      const h = withFile(JSON.stringify({ app: "chessboard", schema: 3, writtenAt: 9000, keys: { save: "{\"v\":1,\"pgn\":\"real\"}" } }));
      h.m.set("chess.writtenAt", "5000"); h.m.set(KEYS.save, "{\"v\":1,\"pgn\":\"stale\"}");
      const P = createPersist(h, () => {});
      P.load();
      assert((await P.recover()) === "restored", "the older cache yields to the file");
      P.set("save", "{\"v\":1,\"pgn\":\"stale\"}");   // beforeunload → saveGame() during the reload delay
      await tick(600);
      assert(P.get("save") === "{\"v\":1,\"pgn\":\"real\"}", "a write after a restore does not clobber what was restored");
      assert(h.writes === 0, "…and nothing stale reaches the file either (" + h.writes + ")");
    }
    // 9. a restore that cannot be written is reported, not silently half-done
    {
      const h = withFile(null);
      let failed = null;
      const P = createPersist(h, (info) => { failed = info; });
      P.load();
      await P.recover();
      const doc = { app: "chessboard", schema: 3, writtenAt: 1, keys: { learn: "a", stats: "b" } };
      let allow = 1;
      const realSet = h.storageSet;
      h.storageSet = (k, v) => (allow-- > 0 ? realSet(k, v) : false);   // quota dies mid-restore
      const ok = P.restoreAll(doc);
      assert(ok === false, "restoreAll() reports a refused write instead of returning as if it wrote");
      assert(failed && failed.key === "restore", "…and latches the failure so the app can say so");
      h.storageSet = realSet;
    }
    // 10. a file that exists and holds nothing is damage, not a fresh install
    {
      const h = withFile(null);
      h.appdataReadKey = async () => ({ empty: true });
      let failed = null;
      const P = createPersist(h, (info) => { failed = info; });
      P.load();
      const r = await P.recover();
      assert(r === "corrupt", "a zero-length profile file reads as corrupt, not missing (" + r + ")");
      assert(failed && failed.key === "appdataCorrupt", "…and the user is told");
    }
    // 11b. …and the damaged file is genuinely left alone. The banner promises
    // exactly that, and the recovery e2e caught it being false: recover()'s own
    // finally released the mirror, and the write the boot path had queued
    // replaced the damaged bytes within MIRROR_DELAY — the one copy the user was
    // told was kept, destroyed moments after they were told.
    {
      const damaged = "{not json at all";
      const h = withFile(damaged);
      let failed = null;
      const P = createPersist(h, (info) => { failed = info; });
      P.load();
      P.set("save", "{\"v\":1,\"pgn\":\"whatever the boot path writes\"}");
      const r = await P.recover();
      await tick(700);
      assert(r === "corrupt" && failed && failed.key === "appdataCorrupt", "an unreadable file is reported (" + r + ")");
      assert(h.writes === 0 && h.file === damaged,
        "…and nothing overwrites it, which is what the banner promises (" + h.writes + " write(s))");
      P.set("learn", "later in the same session");
      await tick(700);
      assert(h.writes === 0 && h.file === damaged, "…for the rest of the session, not just the first moment");
    }
    // 11. an unreadable file is reported too — before 6.1 it returned "none" in
    // silence and the broken file was left in place forever
    {
      const h = withFile("{not json at all");
      let failed = null;
      const P = createPersist(h, (info) => { failed = info; });
      P.load();
      const r = await P.recover();
      assert(r === "corrupt", "a file that will not parse reads as corrupt (" + r + ")");
      assert(failed && failed.key === "appdataCorrupt", "…and says so once");
    }
    // 11c. (19.1 F1) a restore the cache refuses part-way leaves the file
    // whole. Before 19.1 recover() returned without shutting the mirror, the
    // next write flushed the half-restored cache and the refused key fell out
    // of the file's manifest — the native copy lost what the cache had no
    // room for, and the user was told the file was damaged.
    {
      const stats = JSON.stringify({ v: 2, games: [1, 2, 3] });
      const h = withFile(JSON.stringify({ app: "chessboard", schema: 3, writtenAt: 5000,
        keys: { save: JSON.stringify({ v: 1, pgn: "1. Nf3 *" }), stats } }));
      const realSet = h.storageSet;
      h.storageSet = (k, v) => (k === KEYS.stats ? false : realSet(k, v));
      let failed = null;
      const P = createPersist(h, (info) => { failed = info; });
      P.load();
      const r = await P.recover();
      assert(r === "unrestored", "a restore the cache refused is reported as such, not as a damaged file (" + r + ")");
      assert(failed && failed.key !== "appdataCorrupt", "…and the user hears that storage failed (" + (failed && failed.key) + ")");
      h.storageSet = realSet;
      P.set("panelOpen", "1");
      await tick(700);
      assert(h.writes === 0, "…nothing is mirrored over the file (" + h.writes + " write(s))");
      assert(JSON.parse(h.file).keys.stats === stats, "…and the key the cache had no room for is still in the file");
    }
    // 12. the quarantine keeps the evidence it promises to keep
    {
      const h = mem();
      const P = createPersist(h, () => {});
      h.m.set(KEYS.learn, "{oops");
      P.load();
      for (let i = 0; i < 12; i++) { P.load(); P.read("learn"); }   // twelve launches, one bad key
      const list = JSON.parse(P.get("quarantine"));
      assert(list.length === 1 && list[0].raw === "{oops",
        "the same unreadable value is kept once, not pushed on every launch (" + list.length + ")");
      P.clearAll();
      assert(P.get("quarantine") != null, "clearAll() does not destroy the quarantined evidence");
      P.restoreAll({ app: "chessboard", schema: 3, writtenAt: 1, keys: {} });
      assert(P.get("quarantine") != null, "…and neither does a restore");
    }
    // 13. a cache that cannot stamp itself must not report the write as kept:
    // an unstamped cache reads as older than it is and the file overwrites it
    {
      const h = mem();
      let failed = null;
      const P = createPersist(h, (info) => { failed = info; });
      P.load();
      const realSet = h.storageSet;
      h.storageSet = (k, v) => (k === "chess.writtenAt" ? false : realSet(k, v));
      assert(P.set("learn", "x") === false, "a refused revision stamp is a refused write");
      assert(failed && failed.key === "learn", "…and latches");
      h.storageSet = realSet;
    }
    // 14. no bridge at all: nothing mirrors, nothing fails, recover() says none
    {
      const h = mem();
      const P = createPersist(h, () => { throw new Error("must not be called"); });
      P.load();
      P.set("learn", "x");
      assert(await P.recover() === "none", "a browser has no file and no error");
    }
  }
  // 31.0 §6.1: profile/player-summary.json — the shape, and a writer that
  // writes once a while after a change, and not again for the same content
  {
    loadModule(ctx, "src/web/js/library.js");
    loadModule(ctx, "src/web/js/learner.js");
    loadModule(ctx, "src/web/js/repertoire.js");
    ctx.setTimeout = ctx.setTimeout || setTimeout;
    loadModule(ctx, "src/web/js/player-summary.js");
    loadModule(ctx, "src/web/js/summary-writer.js");
    const S = ctx.ChessPlayerSummary, L = ctx.ChessLibrary;
    const lib = Array.from({ length: 25 }, (_, i) => ({ id: "g" + i, side: "w", date: "2026.11." + String(i + 1).padStart(2, "0"), outcome: "loss", plies: 40, fen: "",
      eco: "C50", sans: i % 2 ? "e4 e5 Nf3 Nc6 Bc4" : "d4 d5 c4 e6", motifs: { 10: "fork" }, an: { acc: { w: 60 }, tags: Object.assign(new Array(40).fill(null), { 10: "??" }), losses: [] } }));
    const o = S.playerSummary({ stats: { rating: { r: 1503.4, rd: 80.2 } }, puzzleState: { rating: { r: 1650, rd: 60 } }, library: lib,
      mines: [{ id: "m1", fen: "8/8/8/8/8/8/8/K6k w - - 0 1", played: "Kb1", solution: ["Ka2"], from: { kind: "lib", id: "g3" } }],
      due: { puzzles: 3, endgames: 0, repertoire: 2 }, diagnose: (g, n) => L.diagnose(g, n), playedAt: ctx.ChessLearner.playedAt,
      repertoire: { w: [{ sans: "e4 e5 Nf3 Nc6 Bb5" }], b: [] }, checkGame: ctx.ChessRepertoire.checkGame, now: Date.UTC(2026, 11, 20) });
    assert(o.format === "chessboard.player" && o.version === 1 && o.at === "2026-12-20T00:00:00.000Z" && o.rating.play.r === 1503 && o.rating.puzzle.r === 1650,
      "31.0 §6.1 棋手快照：格式名、版本、两个等级分", JSON.stringify(o.rating));
    assert(o.recent.games === 20 && o.recent.motifs[0].motif === "fork" && o.recent.weakOpenings[0].eco === "C50" && o.due.puzzles === 3 && !("endgames" in o.due)
      && o.mistakes.length === 1 && o.mistakes[0].best === "Ka2",
      "31.0 §6.1 近 20 局的弱母题、最差的开局、到期的复习（0 的不写）、最近的错题引用", JSON.stringify(o.recent).slice(0, 200));
    const ob = (o.offBook || []).map((x) => x.ply + x.played + ">" + x.book.join("|"));
    assert(ob.length === 10 && ob.includes("5Bc4>Bb5") && ob.includes("1d4>e4"),
      "31.0 §6.1 脱谱：第 5 个半着走了 Bc4（自己的谱是 Bb5），或第 1 手就是 d4（谱是 e4）；最多 10 条", ob.join(" "));
    const empty = S.playerSummary({ library: [], mines: [], playedAt: () => 0, now: 0 });
    assert(Object.keys(empty).join() === "format,version,at", "31.0 §6.1 什么都没有时只有三个字段（只增可选字段、省略空值）", Object.keys(empty).join());
    const writes = [];
    let n = 0;
    const W = ctx.ChessSummaryWriter.createSummaryWriter({ host: { appdataWriteKey: async (k, t) => { writes.push([k, t]); return true; } }, delay: 5, build: () => ({ format: "x", at: String(n++), v: 1 }) });
    W.touch(); W.touch();
    await new Promise((r) => setTimeout(r, 30));
    W.touch();
    await new Promise((r) => setTimeout(r, 30));
    assert(writes.length === 1 && writes[0][0] === "player-summary" && JSON.parse(writes[0][1]).v === 1,
      "31.0 §6.1 合并写：两次改动写一次；内容没变（只有时间戳变）不再写", String(writes.length));
    assert(ctx.ChessSummaryWriter.createSummaryWriter({ host: {}, build: () => ({}) }).can === false, "31.0 §6.1 浏览器里没有 appdata：不写");
  }
  // 31.0 §6.3: the weekly update check — only with 允许联网同步 on, only in
  // the shell, once a week; stamped only on an answer, said only when newer
  {
    loadModule(ctx, "src/web/js/version-cmp.js");
    loadModule(ctx, "src/web/js/chunk.js");
    loadModule(ctx, "src/web/js/about-lazy.js");
    const due = ctx.updateDue, W = ctx.WEEK_MS, now = Date.UTC(2026, 11, 20);
    assert(ctx.newerVersion("v31.0.1", "31.0.0") && !ctx.newerVersion("v31.0.0", "31.0.0") && !ctx.newerVersion("v30.9.9", "31.0.0"),
      "31.0 §6.3 版本号逐段按数字比");
    assert(!due(null, now, true) && !due({ v: 1, on: false }, now, true) && !due({ v: 1, on: true }, now, false) && due({ v: 1, on: true }, now, true)
      && !due({ v: 1, on: true, checkedAt: now - W + 1000 }, now, true) && due({ v: 1, on: true, checkedAt: now - W }, now, true)
      && due({ v: 1, on: true, checkedAt: now + 86400000 }, now, true),
      "31.0 §6.3 只在允许联网、桌面应用、距上次有答复满一周（或时钟往回拨过）时查");
    const run = async (sync, answer, ver) => {
      let stored = sync; const toasts = []; let asked = 0;
      const r = await ctx.weeklyUpdate({ now, APP_VERSION: ver === undefined ? "31.0.0" : ver, tf: (k, a) => k + ":" + a[0], toast: (m) => toasts.push(m),
        Host: { hasZero: () => true, checkUpdate: () => { asked++; return Promise.resolve(answer); } },
        Persist: { read: () => ({ value: stored }), setJson: (k, v) => { stored = v; } } });
      return { r, stored, toasts, asked };
    };
    const a1 = await run({ v: 1, on: true, user: "x" }, { tag: "v31.1.0", url: "u" });
    assert(a1.r === "v31.1.0" && a1.stored.checkedAt === now && a1.stored.user === "x" && a1.toasts[0] === "msg.update.weekly:v31.1.0",
      "31.0 §6.3 有新版本：记下查询时间（其余同步设置不动），弹一条提示", JSON.stringify(a1));
    const a2 = await run({ v: 1, on: true }, { tag: "v31.0.0" });
    assert(a2.r === "" && a2.stored.checkedAt === now && !a2.toasts.length, "31.0 §6.3 已是最新：只记时间，不打扰");
    const a3 = await run({ v: 1, on: true }, { error: "timeout" });
    assert(a3.r === null && !("checkedAt" in a3.stored), "31.0 §6.3 没查到：不记时间，下次启动再试");
    const a4 = await run({ v: 1, on: false }, { tag: "v99.0.0" });
    const a5 = await run({ v: 1, on: true }, { tag: "v99.0.0" }, "");
    assert(a4.asked === 0 && a5.asked === 0 && !a4.toasts.length, "31.0 §6.3 没允许联网、或不是打包版本（无版本号）：一次也不问");
  }
}
