/**
 * How the app looks, as data: appearance × board × frame × pieces × size
 * (v8-0-plan A3).
 *
 * Five independent answers:
 *
 *   appearance  system | light | dark — whether the interface is light or
 *               dark; "system" follows prefers-color-scheme live (the default)
 *   board       wood | green | blue — the squares and their marks
 *               ([data-board] in styles.css; 19.0 S8: paper and marble gone)
 *   frame       flat | frame — a flat board with rounded corners and the
 *               coordinates in the squares (the default), or a wooden frame
 *               with the coordinates printed on it
 *   pieceSet    one of PIECE_SET_IDS (board.js draws them)
 *
 *   boardSize   std | max — the board with room round it (33.0, the default),
 *               or filling the window's height as it did through 32.0
 *
 * The shell palette ([data-theme]) is the appearance and nothing else: 33.0
 * has one dark shell and one light one, the same under every board (through
 * 32.0 there were four, tinted to match the board).
 *
 * Pure: no DOM, no storage. app.js and appearance-ui.js apply it.
 * @module look
 */

export const APPEARANCES = ["system", "light", "dark"];

/**
 * The boards, in picker order. 19.0 S8: three (paper and marble are gone; a
 * save that names one reads as wood, readLook).
 */
export const BOARD_IDS = ["wood", "green", "blue"];

export const FRAMES = ["flat", "frame"];
export const BOARD_SIZES = ["std", "max"];

/**
 * The piece sets, in picker order. 16.0 V: Merida is the default — shaded,
 * where cburnett is a line drawing — and like every set (17.0 F: classic,
 * pieces.js, too; the move list's figurines are figurines.js) it is a chunk
 * (lazy-content.js PIECE_CHUNKS); chunk-boot.js fetches the chosen one before
 * the first frame. Every one is licence-cleared in its own module's header
 * and credited in the About panel. 19.0 S8: three — chessnut, fantasy, celtic
 * and spatial are gone; a save that names one reads as Merida (readLook).
 */
export const PIECE_SET_IDS = ["merida", "cburnett", "classic"];

/** What a first run gets. */
export const LOOK_DEFAULT = Object.freeze({ appearance: "system", boardId: "wood", boardFrame: "flat", boardSize: "std", pieceSet: "merida" });

const has = (list, v) => typeof v === "string" && list.includes(v);

/**
 * The look from saved settings, field by field: an unknown value falls back
 * to the default for that field alone — 19.0 S8: so does a set or board an
 * older version offered and this one does not.
 * @param {object|null} s the stored settings object
 * @returns {{appearance: string, boardId: string, boardFrame: string, boardSize: string, pieceSet: string}}
 */
export function readLook(s) {
  const out = Object.assign({}, LOOK_DEFAULT);
  if (!s || typeof s !== "object") return out;
  // 16.0 V: up to 15.x every save wrote the default out as "cburnett", so a
  // cburnett nobody picked (no pieceSetPicked) is the old default, and gets
  // the new one; a pick (pieceSetPicked, 16.0 V on) keeps it
  if (has(PIECE_SET_IDS, s.pieceSet) && (s.pieceSet !== "cburnett" || s.pieceSetPicked === true)) out.pieceSet = s.pieceSet;
  if (has(APPEARANCES, s.appearance)) out.appearance = s.appearance;
  if (has(BOARD_IDS, s.boardId)) out.boardId = s.boardId;
  if (has(FRAMES, s.boardFrame)) out.boardFrame = s.boardFrame;
  if (has(BOARD_SIZES, s.boardSize)) out.boardSize = s.boardSize;
  return out;
}

/** "light" | "dark": the appearance with "system" answered. */
export function resolveAppearance(appearance, prefersDark) {
  if (appearance === "light" || appearance === "dark") return appearance;
  return prefersDark ? "dark" : "light";
}

/**
 * The attributes the stylesheet keys on, for one look.
 * @returns {{theme: string, board: string, frame: string, size: string}}
 */
export function lookAttrs(look, prefersDark) {
  const l = readLook(look);
  return { theme: resolveAppearance(look.appearance, prefersDark), board: l.boardId, frame: l.boardFrame, size: l.boardSize };
}

export const ChessLook = { APPEARANCES, BOARD_IDS, FRAMES, BOARD_SIZES, PIECE_SET_IDS, LOOK_DEFAULT,
  readLook, resolveAppearance, lookAttrs };
