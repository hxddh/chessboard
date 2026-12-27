/**
 * 30.0: the review as data — JSON another program reads, Markdown a person
 * (or an agent) reads — and the way back: a PGN of the positions to train.
 *
 * The picture export (report.js) is for people; this is for tools. Same
 * facts, nothing new invented: every field is one the review already shows —
 * the game's tags and moves, each move's grade (`?!` `?` `??`), the engine's
 * evaluation before and after, its better move, and the coach's sentence
 * (explain.js) where it said one. A missing fact is `null`, never a guess.
 *
 * The training PGN closes the loop the spec asks for: each mistake becomes a
 * game that starts from the position before it (`[SetUp]`/`[FEN]`) with the
 * better move as its one move, which the library, the opening book or any
 * other program imports as it is. Read by an agent, edited, and dropped back
 * on the window, it becomes drills.
 *
 * reviewFacts reads them off the review on the board, through the bag
 * review/panel.js hands it (nothing imported: a chunk would carry a second
 * copy of chess.js); the rest only shapes them. Ships in chunk-report.js
 * with the picture.
 * @module review-export
 */

/** The JSON format's name and version: a reader checks these two first. */
export const FORMAT = "chessboard.review";
export const VERSION = 1;

const num = (v) => (Number.isFinite(v) ? v : null);
const str = (v) => (typeof v === "string" && v ? v : null);

/**
 * The review as one plain object.
 * @param {object} x
 * @param {object} x.tags      the PGN's tags (Event, White, Black, Result, Date…)
 * @param {string} x.startFen  the position the game starts from
 * @param {Array<{san: string, fen: string, side: "w"|"b", moveNo: number,
 *   tag?: string|null, before?: number|null, after?: number|null,
 *   best?: string|null, why?: string|null}>} x.moves
 * @param {{w: number|null, b: number|null}} [x.accuracy]
 * @param {string} [x.app] the app's version
 */
export function reviewData(x) {
  const moves = (x.moves || []).map((m, i) => ({
    ply: i + 1, moveNo: m.moveNo, side: m.side, san: m.san, fenBefore: m.fen,
    grade: str(m.tag), evalBefore: num(m.before), evalAfter: num(m.after),
    best: str(m.best), why: str(m.why),
  }));
  const mistakes = moves.filter((m) => m.grade === "?" || m.grade === "??").map((m) => m.ply);
  return {
    format: FORMAT, version: VERSION, app: str(x.app),
    evalUnit: "centipawns, White's view; mate as ±(10000 − 10·n)",
    tags: Object.assign({}, x.tags || {}),
    startFen: x.startFen,
    accuracy: { w: num(x.accuracy && x.accuracy.w), b: num(x.accuracy && x.accuracy.b) },
    mistakes, moves,
  };
}

/** A PGN tag value, escaped. */
const tagVal = (v) => String(v).replace(/\\/g, "\\\\").replace(/"/g, '\\"');

/**
 * One training game per mistake with a better move: the position before it,
 * and the move that was better. Empty string when there is none.
 * @param {object} data what reviewData returned
 * @param {string} [event] the Event tag
 */
export function trainingPgn(data, event) {
  const out = [];
  for (const m of data.moves) {
    if ((m.grade !== "?" && m.grade !== "??") || !m.best || !m.fenBefore) continue;
    const black = m.fenBefore.split(" ")[1] === "b";
    const no = Number(m.fenBefore.split(" ")[5]) || 1;
    const tags = [["Event", event || "Training"], ["Site", "?"], ["Date", "????.??.??"], ["Round", String(m.ply)],
      ["White", "?"], ["Black", "?"], ["Result", "*"], ["SetUp", "1"], ["FEN", m.fenBefore]];
    const note = m.why ? " {" + m.why.replace(/[{}]/g, "") + "}" : "";
    out.push(tags.map(([k, v]) => "[" + k + ' "' + tagVal(v) + '"]').join("\n") +
      "\n\n" + no + (black ? "... " : ". ") + m.best + note + " *\n");
  }
  return out.join("\n");
}

/** An evaluation as a reader expects it: +1.25, −0.40, #3 / #−2. */
function evalText(cp) {
  if (cp == null) return "—";
  if (Math.abs(cp) >= 9000) { const n = Math.round((10000 - Math.abs(cp)) / 10); return "#" + (cp < 0 ? "-" : "") + n; }
  return (cp >= 0 ? "+" : "-") + (Math.abs(cp) / 100).toFixed(2);
}

/** Markdown table cell: no pipes or line breaks inside. */
const cell = (s) => String(s == null ? "—" : s).replace(/\|/g, "\\|").replace(/\s*\n\s*/g, " ");

/** 31.0: one line of plain text — control characters and line breaks become spaces */
export function oneLine(v) {
  return String(v == null ? "" : v).replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, " ").replace(/ {2,}/g, " ").trim();
}

/**
 * The review as Markdown: the game, the accuracy, the mistakes with their
 * reasons, the whole move table, and the training PGN in a fenced block.
 * Every translated line is one whole key read with tf (8.2 F4): the lines
 * are joined by the document, never the words of one.
 * @param {object} data what reviewData returned
 * @param {function(string): string} t key → text (the page's dictionary)
 * @param {function(string, Array): string} tf key + values → text
 */
export function reviewMarkdown(data, t, tf) {
  const out = [];
  const line = (x) => { out.push(x); };
  // 31.0 (P3): a tag is the file's text — a line break or a control character
  // in [White "…"] would start a heading or a list item of its own
  const tg = {};
  for (const [k, v] of Object.entries(data.tags || {})) tg[k] = oneLine(v);
  line("# " + (tg.White || "?") + " – " + (tg.Black || "?") + (tg.Result && tg.Result !== "*" ? " " + tg.Result : ""));
  line("");
  for (const [k, v] of [["Event", tg.Event], ["Date", tg.Date], ["ECO", tg.ECO], ["Opening", tg.Opening]]) {
    if (v && v !== "?") line("- **" + k + "**: " + v);
  }
  const pct = (v) => (v == null ? "—" : v + "%");
  line(tf("rv.md.accuracyLine", [pct(data.accuracy.w), pct(data.accuracy.b)]));
  line("");
  const bad = data.moves.filter((m) => m.grade === "?" || m.grade === "??");
  line(t("rv.md.mistakesHead"));
  line("");
  if (!bad.length) { line(t("rv.md.none")); line(""); }
  for (const m of bad) {
    const mv = m.moveNo + (m.side === "w" ? ". " : "... ") + m.san + m.grade;
    line(m.best ? tf("rv.md.mistakeBest", [mv, evalText(m.evalBefore), evalText(m.evalAfter), m.best])
      : tf("rv.md.mistake", [mv, evalText(m.evalBefore), evalText(m.evalAfter)]));
    if (m.why) line("  " + m.why);
  }
  line("");
  line(t("rv.md.movesHead"));
  line("");
  line(t("rv.md.tableHead"));
  line("|---|---|---|---|---|");
  for (const m of data.moves) {
    line("| " + m.moveNo + (m.side === "w" ? "." : "…") + " | " + cell(m.san) + " | " + cell(m.grade || "") + " | " + evalText(m.evalAfter) + " | " + cell(m.best) + " |");
  }
  const pgn = trainingPgn(data, tg.Event);
  if (pgn) {
    line("");
    line(t("rv.md.trainingHead"));
    line("");
    line(t("rv.md.trainingNote"));
    line("");
    line("```pgn");
    line(pgn.trimEnd());
    line("```");
  }
  return out.map((x) => x + "\n").reduce((a, x) => a.concat(x), "");
}

/**
 * Every fact the export writes, gathered from the review on the board.
 * @param {object} d analysisFor, sanHistory, gameAt, startFen, openingFor, t,
 *   appVersion, Chess, ChessExplain, ChessReview, START_FEN
 * @param {string} pgn the game's PGN, for its tags
 * @returns {object|null} reviewData's object, with its trainingPgn; null unreviewed
 */
export function reviewFacts(d, pgn) {
  const { analysisFor, sanHistory, gameAt, startFen, openingFor, t, Chess, ChessExplain, ChessReview, START_FEN } = d;
  const appVersion = typeof d.appVersion === "function" ? d.appVersion() : d.appVersion;
  const a = analysisFor();
  if (!a || !a.tags) return null;
  const h = sanHistory();
  /** A UCI move as SAN in `fen`, or null. */
  const sanFor = (fen, uci) => {
    if (typeof uci !== "string" || uci.length < 4) return null;
    try {
      const m = new Chess(fen).move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] || undefined });
      return m ? m.san : null;
    } catch (_) { return null; }
  };
  /** The coach's sentence at ply `i`, plain SAN, or null where it has none. */
  const whyAt = (i) => {
    if (!a.bests || !a.bests[i] || (a.tags[i] !== "?" && a.tags[i] !== "??")) return null;
    const ex = ChessExplain.explainMistake({ far: a.far && a.far[i],
      fen: gameAt(i).fen(), played: h[i], best: a.bests[i],
      bestLine: a.pvs ? a.pvs[i] : null, line: a.pvs ? ChessExplain.lineAfter(a.pvs, h, i) : null,
      evalBefore: a.scalars && a.scalars[i], evalAfter: a.scalars && a.scalars[i + 1],
    }, Chess);
    if (!ex) return null;
    return ChessExplain.explainParts(ex, t).map((p) => (typeof p === "string" ? p : p.san)).join("") || null;
  };
  const tags = {};
  for (const m of String(pgn || "").matchAll(/^\[(\w+) "((?:[^"\\]|\\.)*)"\]$/gm)) tags[m[1]] = m[2].replace(/\\(.)/g, "$1");
  const op = openingFor ? openingFor(Infinity) : null;
  if (op && op[0] && !tags.ECO) tags.ECO = op[0];
  if (op && op[1] && !tags.Opening) tags.Opening = op[1];
  const moves = h.map((san, i) => {
    const fen = gameAt(i).fen();
    const f = fen.split(" ");
    return { san, fen, side: f[1], moveNo: Number(f[5]) || 1, tag: a.tags[i] || null,
      before: a.scalars ? a.scalars[i] : null, after: a.scalars ? a.scalars[i + 1] : null,
      best: a.bests ? sanFor(fen, a.bests[i]) : null, why: whyAt(i) };
  });
  const first = startFen() ? (startFen().split(" ")[1] === "b" ? "b" : "w") : "w";
  const sum = ChessReview.summarizeWinPct(a.scalars, h, first);
  const acc = { w: sum ? sum.acc.w : null, b: sum ? sum.acc.b : null };
  if (a.acc) { if (a.acc.w != null) acc.w = a.acc.w; if (a.acc.b != null) acc.b = a.acc.b; }
  const data = reviewData({ tags, startFen: startFen() || START_FEN, moves, accuracy: acc, app: appVersion || null });
  data.trainingPgn = trainingPgn(data, tags.Event);
  return data;
}

/**
 * Save the review on the board as `kind` ("json" | "md"): review/panel.js's
 * 导出复盘数据 / 导出复盘文字. `d` is reviewFacts's bag and tf, toast,
 * pgnFileName, and `io()` — io-lazy.js (pgnText, exportText).
 */
export async function save(kind, d) {
  const { t, tf, toast, pgnFileName, io } = d;
  let pgn = "";
  try { pgn = await io().pgnText(); } catch (_) { pgn = ""; }
  const data = reviewFacts(d, pgn);
  if (!data) { toast(t("rv.noReport")); return; }
  const base = pgnFileName().replace(/\.pgn$/, "");
  if (kind === "json") await io().exportText(base + ".review.json", JSON.stringify(data, null, 2) + "\n", "application/json", t("rv.exportTextTitle"));
  else await io().exportText(base + ".review.md", reviewMarkdown(data, t, tf), "text/markdown", t("rv.exportTextTitle"));
}

export const ChessReviewExport = { FORMAT, VERSION, reviewData, trainingPgn, reviewMarkdown, reviewFacts, save };
