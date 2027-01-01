/**
 * 导入导出：棋谱、剪贴板、学习数据与整份档案。
 *
 * v8-1-plan F3: app.js's FEN / PGN I/O section and its two 6.0 file sections,
 * moved whole — the PGN written out (the tree's serializer, chess.js's
 * movetext as the fallback), the one text export with its three fallbacks
 * (native dialog, browser download, clipboard), the list picker a many-game
 * file opens, the PGN import itself, the paste and the file pickers, and the
 * learning file and the whole profile, out and back in. Moved, not rewritten:
 * the bodies are the ones app.js had.
 *
 * Everything it needs from the app arrives in the bag handed to `createIO()`,
 * createLibraryUI's shape; nothing here reaches back into app.js. The pure
 * modules are imported, not passed, because they are the same objects app.js
 * imports.
 * @module io
 */
import { ChessLearning } from "./learning.js";
import { ChessDeepLink } from "./deeplink.js";

/**
 * @param {object} d everything this module borrows from app.js (and bundle singletons via io-lazy.js)
 */
export function createIO(d) {
  const {
    Chess, ChessDialog, ChessEditor, ChessTree, ChessHost, ChessPgnParser, ChessPgn, ChessLibrary, tdot, sideName,
    doc, t, tf, Persist, game, store, gameLoad, gameLoadPgn, sanHistory, startFen, headerPairs, baseGame, toast, dismissToast,
    confirmNative, saveSettings, saveGame, OppUI, invalidateEngine, maybeEngineTurn, tcTag, resetClocks,
    loadLearnState, Mistakes, loadMines, Progress, loadPuzzleState, restoreAnalysis, History, renderStats,
    LibraryUI, RepUI, loadAchSeen, syncAutoFlip, gameResultToken, clearEndingFlags, adoptHeaderResult,
    stopEditor, moveCount, Shell, switchMode, appGameOver, setViewIndex, analyzeGame, SCAN_BUDGET,
  } = d;
  const document = doc;
  const Host = ChessHost;
  const Dlg = ChessDialog;

  // --- FEN / PGN I/O ---
  async function copyText(text, okMsg) {
    try { await Host.writeClipboard(text); toast(okMsg); }
    catch (_) { toast(t("msg.copy.failed"), "fault"); }
  }

  /** Standard-conforming PGN: Seven Tag Roster + result token appended. */
  function pgnForExport() {
    const d = new Date();
    const p = (n) => String(n).padStart(2, "0");
    const engineName = "Stockfish 19 (" + OppUI.enName(store.session.difficulty) + ")";
    const white = store.session.mode === "ai" ? (store.session.humanColor === "w" ? "Player" : engineName) : "Player 1";
    const black = store.session.mode === "ai" ? (store.session.humanColor === "b" ? "Player" : engineName) : "Player 2";
    const result = gameResultToken();
    const tagPairs = [
      ["Event", "Casual game"],
      ["Site", "Chessboard"],
      ["Date", d.getFullYear() + "." + p(d.getMonth() + 1) + "." + p(d.getDate())],
      ["Round", "-"],
      ["White", white],
      ["Black", black],
      ["Result", result],
    ];
    // 34.0: a game that came in with its own names keeps them. Copied out, 阿罗尼扬
    // against 阿南德 was 「Player」 against 「Stockfish」, dated today
    const own = store.game.imported ? headerPairs().filter(([k, v]) => v && !["Result", "SetUp", "FEN"].includes(k)) : [];
    if (own.some(([k, v]) => (k === "White" || k === "Black") && !/^\?*$/.test(v))) {
      for (const [k, v] of own) { const p = tagPairs.find((x) => x[0] === k); if (p) p[1] = v; else tagPairs.push([k, v]); }
      for (const k of ["Event", "Site", "Date", "Round", "White", "Black"]) if (!own.some((x) => x[0] === k)) tagPairs.find((x) => x[0] === k)[1] = k === "Date" ? "????.??.??" : "?";
    } else
    tagPairs.push(["TimeControl", tcTag()]);
    if (result !== "*" && !own.length) {
      tagPairs.push(["Termination", store.game.flagFall ? "time forfeit" : "normal"]);
    }
    const sf = startFen();
    if (sf) tagPairs.push(["SetUp", "1"], ["FEN", sf]);
    // the tree writes the file: variations, comments, NAGs and shapes go out
    // as they came in, and the result token once (v6-plan Q2.2). The chess.js
    // path below is the fallback for a tree that fell out of step.
    if (treeInStep()) return ChessPgnParser.serializePgn(ChessTree.toPgnGame(store.game.tree, tagPairs));
    const tags = tagPairs.map(([k, v]) => "[" + k + " \"" + v + "\"]").join("\n");
    // game.pgn() may itself carry SetUp/FEN headers — keep only its movetext,
    // wrapped to the PGN-recommended 80 columns
    // chess.js already ends the movetext with the result token when the
    // header carries one (an imported game does) — strip it, so the token is
    // written exactly once, and by us (v6-plan D1)
    const movetext = ChessPgn.stripResult(game.pgn().split("\n\n").pop());
    const tokens = (movetext + " " + result).split(/\s+/).filter(Boolean);
    const lines = [];
    let line = "";
    for (const tk of tokens) {
      if (line && line.length + 1 + tk.length > 80) { lines.push(line); line = tk; }
      else line = line ? line + " " + tk : tk;
    }
    if (line) lines.push(line);
    return tags + "\n\n" + lines.join("\n") + "\n";
  }

  /** Does the tree still hold the line chess.js is standing on? */
  function treeInStep() {
    const tree = store.game.tree;
    if (!tree || tree.startFen !== baseGame().fen()) return false;
    const line = store.game.line;
    const h = sanHistory();
    if (line.length !== h.length + 1) return false;
    for (let i = 0; i < h.length; i++) {
      const n = ChessTree.nodeAt(tree, line[i + 1]);
      if (!n || n.san !== h[i]) return false;
    }
    return true;
  }

  function pgnFileName() {
    const d = new Date();
    const p = (n) => String(n).padStart(2, "0");
    return "chess-" + d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) +
      p(d.getHours()) + p(d.getMinutes()) + p(d.getSeconds()) + ".pgn";
  }

  /**
   * What to say after a file has been written.
   *
   * 「已导出 report.png」 was a file name for a file the app had just put
   * somewhere the player never saw. It was fine only while `revealPath`
   * worked, and `revealPath` is best-effort: no `os.revealPath` on this build,
   * or a throw, and it returned quietly. So when the folder did not open, the
   * app had reported success and said nothing about where.
   *
   * The folder opened → the name is enough, you are looking at it.
   * It did not → the path is the answer to "where did it go", and it goes in
   * the longer toast tier because it is a sentence to read rather than a
   * receipt to ignore.
   */
  function savedToast(name, path, revealed) {
    if (revealed) toast(tf("msg.export.doneN", [name]));
    else toast(tf("msg.export.doneAtN", [path]), "fix");
  }

  /**
   * 5.2.1: what a text export does when the native dialog REFUSED.
   *
   * Two failures look alike from the catch block and mean opposite things.
   * No dialog API at all (Host.NO_FILE_DIALOG) is a build without dialogs —
   * a browser, or a test standing in for one — and the browser download path
   * is the right fallback. A dialog API that is there and rejected the call
   * is the shell saying no (5.0.0–5.2.0: permission_denied from an unlisted
   * builtin command), and inside the shell an `<a download>` click does
   * nothing — after which the toast said 「已导出 … 在下载文件夹里」 about a
   * file that did not exist. For that case the honest fallback is the
   * clipboard, and the toast says so.
   * @returns {boolean} true when the clipboard took it and nothing else should run
   */
  async function exportTextFallback(err, text) {
    if (!Host.hasZero() || !err || err.name === Host.NO_FILE_DIALOG) return false;
    // the shell refusing a write because the file is too big is not the same
    // failure as the shell having no dialog, and said so wrongly before this fix
    const tooBig = err.name === Host.FILE_TOO_LARGE || /InvalidRequest|too ?large/i.test(String(err && err.message));
    await copyText(text, t(tooBig ? "msg.export.tooLargeCopied" : "msg.export.bridgeCopied"));
    return true;
  }

  /**
   * 6.0: one text export, not two copies of it (v6-plan D9). The native
   * dialog first, the browser download second, the clipboard last — the three
   * fallbacks were written out twice, once for PGN and once for the learning
   * file, and differed only in MIME type and title.
   */
  async function exportText(name, text, mime, title, recent, onStaged) {
    if (Host.hasZero()) {
      try {
        // v8-1-plan N2: dialog, write, reveal and recent list all in main.zig
        const saved = await Host.saveText({ title, name, text, recent, onStaged });
        if (!saved) { toast(t("msg.export.cancelled")); return; }
        savedToast(saved.name, saved.path, saved.revealed);
        return;
      } catch (err) { if (await exportTextFallback(err, text)) return; }
    }
    try {
      const blob = new Blob([text], { type: mime });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = name;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
      toast(tf("msg.export.doneDl", [name]), "fix");
    } catch (_) {
      copyText(text, t("msg.export.restrictedCopied"));
    }
  }

  async function downloadPgn() {
    if (!sanHistory().length) { toast(t("msg.export.noGame"), "fix"); return; }
    await exportText(pgnFileName(), pgnForExport(), "application/x-chess-pgn", t("dlg.exportPgn"), true);
  }

  function pickFromList(title, items, opts) {
    const modal = document.getElementById("pick-modal");
    const list = document.getElementById("pick-list");
    const titleEl = document.getElementById("pick-title");
    if (!modal || !list) return Promise.resolve(items.length ? 0 : null);
    if (titleEl) titleEl.textContent = title;
    const cancel = document.getElementById("pick-cancel");
    if (cancel) cancel.textContent = (opts && opts.cancelLabel) || t("act.cancel");
    list.replaceChildren();
    items.forEach((it, i) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "pick-item" + (it.primary ? " primary" : "");
      b.dataset.i = String(i);
      b.textContent = it.label;
      if (it.tag) {
        const tag = document.createElement("span");
        tag.className = "pick-tag";
        tag.textContent = it.tag;
        b.appendChild(tag);
      }
      if (it.sub) {
        const s = document.createElement("span");
        s.className = "pick-sub";
        s.textContent = it.sub;
        b.appendChild(s);
      }
      list.appendChild(b);
    });
    Dlg.open(modal, list.querySelector(".pick-item"));
    return new Promise((resolve) => { store.ui.pickResolver = resolve; });
  }
  function finishPick(v) {
    const modal = document.getElementById("pick-modal");
    Dlg.close(modal);
    if (store.ui.pickResolver) { store.ui.pickResolver(v); store.ui.pickResolver = null; }
  }

  /**
   * @param {string} text PGN
   * @param {string} label where it came from (for the toast)
   * @param {object} [prompt] override the replace-current-game confirmation.
   * Loading a save slot goes through the same import path, but telling the
   * user "Import PGN — importing replaces the current game" when they clicked
   * a save slot describes the plumbing rather than what they did.
   */
  /**
   * @param {boolean} [asAnalysis] v10-0-plan A1 (分析一局): the game is on the
   *   board to be analysed — the engine does not play on in it and it is not
   *   filed (store.session.analysisBoard); any other import clears that
   */
  async function importPgnText(text, label, prompt, asAnalysis) {
    let text0 = (text || "").trim();
    if (!text0) { toast(t("msg.import.empty"), "fix"); return false; }
    // A PGN file may hold a whole database — importing only the last game (the
    // old behaviour) silently threw away everything before it.
    let games;
    try { games = ChessPgnParser.splitGames(text0); }
    catch (_) { games = ChessPgn.splitGames(text0); }
    if (games.length > 1) {
      const items = games.map((g, i) => {
        const s = ChessPgn.summary(g);
        return {
          label: (i + 1) + ". " + s.white + " — " + s.black + "  " + s.result,
          sub: tdot(s.event, s.date, s.plies ? tf("mm.plies", [s.plies]) : ""),
        };
      });
      const pick = await pickFromList(tf("dlg.pickGame", [games.length]), items);
      if (pick == null) { toast(t("msg.import.cancelled")); return false; }
      text0 = games[pick];
    }
    const ask = prompt || { msg: t("dlg.importPgn"), title: t("dlg.importPgnTitle"), ok: t("dlg.import") };
    // 14.0 A3: only a game still being played has anything to lose — a
    // finished one is in 战绩, an imported one or an analysis board in its file
    if (d.atStake() &&
        !(await confirmNative(ask.msg, ask.title, { ok: ask.ok, cancel: t("act.cancel") }))) {
      return false;
    }
    // the parser is the reader now (v6-plan Q2.2); chess.js's load_pgn only
    // gets a look at text the parser cannot place
    let parsed = false, at = null;
    try {
      const g = ChessPgnParser.parsePgn(text0).games[0];
      parsed = !!g && g.root.children.length > 0;
    } catch (err) { parsed = false; at = err && err.move; }
    if (!parsed && ChessPgn.legacyReadable(text0)) { // 23.0: never a text that would freeze it (pgn.js)
      const probe = new Chess();
      parsed = probe.load_pgn(text0, { sloppy: true }) && probe.history().length > 0;
    }
    // A game exported before its first move is legal PGN with no movetext, and
    // it is what a save slot or an export holds for a study position. chess.js
    // will not parse that shape, so fall back to its [SetUp]/[FEN] tags rather
    // than call the file malformed.
    const importFen = parsed ? null : ChessPgn.startFen(text0);
    if (!parsed && (!importFen || !new Chess().validate_fen(importFen).valid)) {
      // 39.0: the move it stops at, where the parser could name one
      toast(at ? tf("msg.import.badMove", [at.no, sideName(at.side), at.san.slice(0, 12)]) : t("msg.import.badPgn"), "fault");
      return false;
    }
    // 6.1 (v6-plan Q2.2 said this and it was only ever wired into the manual
    // "load FEN" dialog): a [SetUp]/[FEN] game starts wherever its header
    // says, and chess.js's validate_fen accepts positions no game can reach —
    // two kings of a colour, a side already in check while its opponent is to
    // move. Read the header as written, because the parser has already handed
    // its FEN through chess.js by now and chess.js keeps only one king.
    {
      const headerFen = ChessPgn.startFen(text0);
      if (headerFen && ChessEditor) {
        // allowTerminal: the editor refuses a position with no legal move
        // because there would be nothing to play, but a game that starts from
        // a checkmate or a stalemate is a normal study file. Only the
        // structural and reachability checks belong on this path.
        const bad = ChessEditor.validate(ChessEditor.fromFen(headerFen, Chess), Chess, { allowTerminal: true });
        if (bad) { toast(t(bad), "fault"); return false; }
      }
    }
    invalidateEngine();
    stopEditor();
    if (parsed) {
      gameLoadPgn(text0, { sloppy: true });
    } else {
      gameLoad(importFen);
      game.header("SetUp", "1", "FEN", importFen);
    }
    store.game.selection = null;
    store.game.viewIndex = sanHistory().length;
    store.game.imported = true;
    // a game from a file is not the one the statistics filed last: without
    // this, analysing it wrote its accuracy onto that earlier record
    // (v10-0-plan A1; loadHistoryRecord sets its own id after the import)
    store.game.recordedId = null;
    { // 39.0: a player of it is you, by the names you told the library or answered to in a review
      const h = game.header() || {};
      store.game.side = ChessLibrary.sideOf(["White", "Black"].map((k) => [k, h[k] || ""]), (store.session.libNames || []).concat(store.session.youNames || []));
    }
    clearEndingFlags();
    // the file's [Result] survives the import as a terminal state: a decisive
    // result that the board does not explain is a resignation, a draw that
    // the rules do not explain is an agreed one. Before 6.0 the result was
    // dropped and the export wrote `*` under a game the file called 1-0.
    adoptHeaderResult();
    // 7.6 §1c: a game analysed before comes back analysed, without a search
    restoreAnalysis();
    resetClocks(); syncAutoFlip();
    // a trainer draws its own board and a page covers it: the game opens in play, on the board (Codex on #86)
    // 分析一局 is nobody's game against the engine: on the two-player board,
    // as 空白棋盘 is, its strips name the file's players (or 玩家 1 / 2) — in
    // an engine game a header-less paste read 「尼可 1397 · 你赢了」 (14.0 A1)
    if (asAnalysis) switchMode("pvp");
    else if (store.session.mode === "learn" || store.session.mode === "puzzle") switchMode(store.ui.playMode === "pvp" ? "pvp" : "ai");
    // after the switch, which clears it: 分析一局 from a trainer (⌘K) is still
    // an analysis, not a game the engine replies in (Codex on #113). The
    // switch has already asked for the engine's move, and that ask does not
    // look at the flag again once it is under way: retire it (Codex on #114).
    store.session.analysisBoard = !!asAnalysis;
    if (asAnalysis) invalidateEngine();
    Shell.toBoard(); store.commit("game", "action"); saveGame();
    const said = sanHistory().length ? tf("msg.import.doneN", [moveCount(Math.ceil(sanHistory().length / 2))]) : t("mm.positionLoaded");
    // 42.1: a game to review, or one reviewed before, is on the board with its
    // review beside it, and the toast lay over the curve: it is read out only
    const live = doc.getElementById("board-live");
    if (live && sanHistory().length && (asAnalysis || store.session.analysis)) {
      dismissToast(); // what the last try said (「这一步走不了」) is over, and does not go by itself
      live.textContent = said;
    }
    else toast(said);
    maybeEngineTurn();
    return true;
  }

  async function pastePgn() {
    try {
      // Host bridge first: the packaged WebView may not grant the page
      // clipboard-read permission, but the native side always can.
      const text = await Host.readClipboard();
      importPgnText(text, t("mm.clipboard"));
    } catch (_) {
      toast(t("msg.clipboard.readFailed"), "fault");
    }
  }

  /**
   * Toast for a failed host-side read. An oversized file gets its own words:
   * it is the one failure the player can act on, and lumping it in with
   * "could not open the file" is what made a truncated PGN library look like
   * a corrupt one.
   */
  function toastReadFailure(err) {
    if (err && err.name === Host.FILE_TOO_LARGE) {
      toast(tf("mm.fileTooLarge", [Math.floor((err.limit || 0) / 1024)]));
      return;
    }
    toast(t("msg.file.readFailed"), "fault");
  }

  /**
   * Files dropped on the window (Host.onDropFiles) and 24.0's documents the
   * OS opened with the app (Host.onOpenFiles): the first on the board, the
   * other .pgn files into the library (25.0, review-24.0 P3).
   *
   * 25.1 (review-25.0 §2): one after the other. The board's import was not
   * awaited: the library's ran beside its confirm and its game picker, a
   * cancelled or refused file was listed as a recent document all the same,
   * and a failure reached nobody. (A time window that sent a second take
   * to the library was tried and dropped: two files opened a second apart
   * on purpose are two requests, and the board is where the second one goes.)
   */
  /**
   * 30.0: chessboard: links (deeplink.js) — checked whole, then opened as
   * the PGN they make, through the same import as a file: the game on the
   * board asks before it is replaced, and the link is undone, saved and
   * reviewed like any other. A link that fails names the field it failed on.
   */
  /** 31.0: which openLinks call is the latest — a review still running for an older one is not shown */
  const linkRun = { n: 0 };
  async function openLinks(links) {
    const run = ++linkRun.n;
    let review = null;
    for (const link of links) {
      const p = ChessDeepLink.parseLink(link, Chess);
      if (!p.ok) { toast(tf("link.bad", [p.field]), "fault"); continue; }
      if (run !== linkRun.n) return;
      if (!(await importPgnText(ChessDeepLink.linkPgn(p), t("link.label"), undefined, true))) continue;
      // the position it names, and its review when it asks for one
      setViewIndex(p.ply);
      // 31.0 (P2): the review belongs to the game this link opened — its tree
      // is the token: a later link, a file or a new game meanwhile is another
      // tree, and the view is left alone. No moves, nothing to review (a bare
      // FEN link); a failed pass is said by analyzeGame, never thrown here.
      if (p.view !== "review" || !sanHistory().length) continue;
      const tree = store.game.tree;
      const mine = () => run === linkRun.n && store.game.tree === tree;
      review = Promise.resolve(analyzeGame(SCAN_BUDGET)).then(() => {
        if (!mine()) return;
        store.ui.reviewOpen = true;
        setViewIndex(p.ply);
      }).catch(() => {});
    }
    // the last link's review is what this call ends with
    if (review) await review;
  }

  async function openPaths(payload) {
    const links = payload && Array.isArray(payload.links) ? payload.links.filter((l) => typeof l === "string" && l) : [];
    if (links.length) await openLinks(links);
    if (payload && payload.links && !(payload.paths && payload.paths.length)) return;
    const paths = Host.normalizePaths(payload && payload.paths ? payload.paths : payload);
    const p = paths.find((x) => /\.(pgn|txt)$/i.test(x));
    if (p) {
      try { if (await importPgnText(await Host.readTextFile(p), p)) Host.addRecentDocument(p); } catch (err) { toastReadFailure(err); }
    }
    for (const q of paths.filter((x) => x !== p && /\.pgn$/i.test(x))) {
      try { await LibraryUI.importPgnToLibrary(await Host.readTextFile(q), q, { wait: true }); Host.addRecentDocument(q); } catch (err) { toastReadFailure(err); }
    }
  }

  /** Open a .pgn file: native dialog via the host bridge, <input> in browsers. */
  /**
   * @param {(text: string, label: string) => any} [sink] where the file goes.
   * The library import wants the same two pickers — native dialog, browser
   * fallback, the same recent-documents bookkeeping — and a different
   * destination; duplicating the picker to change the last line is how the two
   * quietly drift apart.
   */
  async function openPgnFile(sink) {
    const take = typeof sink === "function" ? sink : importPgnText;
    if (Host.hasZero()) {
      try {
        // v8-1-plan N2: main.zig opens, reads and lists it as recent; no path
        const picked = await Host.openPgn({ title: t("dlg.openPgn"), recent: true });
        if (picked) take(picked.text, picked.name); // null: cancelled
        return;
      } catch (err) {
        // "there is no file dialog on this build" is not a read failure — it
        // is the reason to use the browser's own picker, which is sitting
        // right below. Anything else really did fail to read.
        if (!err || err.name !== Host.NO_FILE_DIALOG) { toastReadFailure(err); return; }
      }
    }
    const input = document.createElement("input");
    input.type = "file";
    input.accept = ".pgn,.txt";
    input.onchange = () => {
      const f = input.files && input.files[0];
      if (!f) return;
      const reader = new FileReader();
      reader.onload = () => take(Host.decodeText(reader.result), f.name);
      reader.readAsArrayBuffer(f);
    };
    input.click();
  }

  // --- learning data: out as one file, back in as a merge (learning.js) ---
  const Learning = ChessLearning;
  // v8-2-plan T4: the repertoire whole (its lines are in their own store
  // once its chunk is up; the header holds 400 a side) and its cards' schedules
  async function learningBag() {
    await RepUI.ready();
    await LibraryUI.ready();
    const bag = {};
    for (const k of Learning.LEARNING_KEYS) bag[k] = Persist.get(k);
    bag.stats = JSON.stringify(History.load()); // 41.0: every game, not the ones the record holds
    bag.repertoire = RepUI.bag(bag.repertoire);
    return bag;
  }
  function learningFileName() {
    const d = new Date();
    const pad = (n) => String(n).padStart(2, "0");
    return "chessboard-learning-" + d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate()) + ".json";
  }
  async function exportLearning() {
    const doc = Learning.pack(await learningBag(), Date.now());
    await exportText(learningFileName(), JSON.stringify(doc, null, 2), "application/json", t("dlg.exportLearning"));
  }
  /** Merge a learning file into this machine's data and rebuild the views. */
  async function importLearningText(text) {
    let doc = null;
    try { doc = JSON.parse(text); } catch (_) { doc = null; }
    if (!Learning.isLearningDoc(doc)) { toast(t("msg.learning.badFile"), "fix"); return; }
    const merged = Learning.merge(await learningBag(), doc, Mistakes.MAX_MINES);
    for (const [k, v] of Object.entries(merged)) if (k !== "stats") Persist.setJson(k, v);
    if (merged.stats) History.save(merged.stats);
    // the in-memory copies re-read what was just written — the same loaders
    // startup uses, so an imported book is served exactly like a saved one
    if (merged.mines) store.session.mines = loadMines();
    if (merged.learn) store.session.learnState = loadLearnState();
    if (merged.puzzles) store.session.puzzleState = loadPuzzleState();
    if (merged.progress) store.session.progress = Progress.coerce(Persist.read("progress", (v) => v).value);
    if (merged.achievements) store.session.achSeen = loadAchSeen();
    if (merged.repertoire) RepUI.reload();
    renderStats();
    store.commit("session", "sync");
    toast(tf("msg.learning.imported", [store.session.mines.length]));
  }
  document.getElementById("learning-export").onclick = () => { exportLearning(); };

  // --- 6.0: the whole profile, out and back in (v6-plan Q1.1) --------------
  // The learning export is a merge of the things nobody can download again.
  // This is a copy of everything — the current game, the slots, the settings,
  // the record — for moving to another machine or for keeping. Import is a
  // replacement, and says so before the picker opens.
  function allDataFileName() {
    const d = new Date();
    const pad = (n) => String(n).padStart(2, "0");
    return "chessboard-all-" + d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate()) + ".json";
  }
  /**
   * v8-2-plan F5: 「正在准备…」 beside the button while the file is built and
   * crosses the bridge. Ten thousand games are ~28 MB, dozens of pieces sent
   * before main.zig can show the save dialog, and for those seconds the click
   * had no answer at all. A live region, so a screen reader hears it too; it
   * is never hidden, only emptied (an empty one takes no room), because a
   * region that appears with its text already in it is often not read.
   */
  function allDataStatus(msg) {
    const el = document.getElementById("alldata-status");
    if (el) el.textContent = msg;
  }
  async function exportAllData() {
    allDataStatus(t("msg.allData.preparing"));
    try {
      // a frame for the line to show before the stringify below holds the thread
      await new Promise((r) => setTimeout(r, 30));
      saveGame();
      saveSettings();
      await LibraryUI.ready(); await RepUI.ready();   // v8-0-plan C1: the games are in the export once the library is loaded; the repertoire's records once its chunk is (M3 评审)
      // 34.0: a library that could not be read is left out of the file, and importing
      // such a file deletes the library there is: no backup rather than that one
      if (store.session.libUnreadable) { toast(t("msg.allData.noLib"), "fault"); return; }
      // compact (v8-0-plan F3): the values are JSON strings already, so the
      // two-space indent only padded the envelope — and every byte of the file
      // crosses the bridge
      await exportText(allDataFileName(), JSON.stringify(RepUI.forExport(Persist.exportAll())), "application/json", t("dlg.exportAll"),
        // the last piece opens the dialog: the dialog is the answer from there
        // — unless its stage was lost and it all goes again (M1 评审)
        false, (last) => allDataStatus(last ? "" : t("msg.allData.preparing")));
    } finally { allDataStatus(""); }
  }
  async function importAllDataText(text) {
    let doc = null;
    try { doc = JSON.parse(text); } catch (_) { doc = null; }
    if (!Persist.isProfileDoc(doc)) { toast(t("msg.allData.badFile"), "fix"); return; }
    // 25.4: refused (a full cache), the restore put everything back as it
    // was — so no freeze, no "imported" and no reload onto a profile that is not there
    if (!Persist.restoreAll(doc)) { toast(t("msg.storage.failed"), "fault"); return; }
    // v8-0-plan F3: the page still stands on the old profile until the reload
    // below, and the reload's own beforeunload saveGame() wrote that old game
    // over the imported save — the one key that never came back equal. Freeze
    // writes as recover() does after a restore; the flush still runs.
    Persist.freeze();
    await Persist.flushMirror();
    // 41.0: …and the games into IndexedDB. With no native file there is no flush to
    // wait with, and the reload came before two thousand of them were in
    await Persist.bulkSettled();
    toast(t("msg.allData.imported"));
    // every module holds a copy of what it read at startup; a reload is the
    // one way to make all of them read the new profile
    setTimeout(() => location.reload(), 900);
  }
  /**
   * 30.0 心智减法: one 导入… for both files. The file is chosen first and read
   * for what it is — a learning file is merged (the merge's note, then the
   * merge), a full backup replaces everything (the same danger question as
   * before, now with the file in hand), anything else is refused. The two
   * sections and their twin 导入 buttons asked the user to know beforehand
   * which kind of file they held; the file knows.
   */
  async function pickBackupText() {
    if (Host.hasZero()) {
      try {
        const picked = await Host.openPgn({ title: t("dlg.importBackup"), max: Host.ALL_DATA_MAX });
        return picked ? picked.text : null;
      } catch (err) {
        if (!err || err.name !== Host.NO_FILE_DIALOG) { toastReadFailure(err); return null; }
      }
    }
    return new Promise((resolve) => {
      const input = document.createElement("input");
      input.type = "file";
      input.accept = ".json";
      input.onchange = () => {
        const f = input.files && input.files[0];
        if (!f) { resolve(null); return; }
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ""));
        reader.onerror = () => resolve(null);
        reader.readAsText(f);
      };
      input.click();
    });
  }
  /** What a backup file is: "learning", "profile" or null. */
  function backupKind(text) {
    let doc = null;
    try { doc = JSON.parse(text); } catch (_) { return null; }
    if (Learning.isLearningDoc(doc)) return "learning";
    if (Persist.isProfileDoc(doc)) return "profile";
    return null;
  }
  async function importBackup() {
    const text = await pickBackupText();
    if (text == null) return;
    const kind = backupKind(text);
    if (kind === "learning") {
      if (await confirmNative(t("dlg.importLearning"), t("act.learningImport"),
        { ok: t("act.learningImport"), cancel: t("act.cancel") })) await importLearningText(text);
    } else if (kind === "profile") {
      if (await confirmNative(t("dlg.importAll"), t("act.allImport"),
        { ok: t("act.allImport"), cancel: t("act.cancel"), danger: true })) await importAllDataText(text);
    } else toast(t("msg.allData.badFile"), "fix");
  }
  document.getElementById("alldata-export").onclick = () => { exportAllData(); };
  document.getElementById("backup-import").onclick = () => { importBackup(); };

  return {
    copyText, pgnForExport, pgnFileName, savedToast, exportText, downloadPgn, pickFromList, finishPick,
    importPgnText, pastePgn, toastReadFailure, openPgnFile, openPaths, openLinks,
  };
}
