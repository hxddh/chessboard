/**
 * 导入导出的门：io.js (chunk-io.js) 在第一次点导入、导出、复制或拖入文件时按需载入。
 *
 * 28.0: PGN / 学习数据 / 整份档案的读写从不在首屏用到；把 io.js 与它独享的
 * learning.js 移进 chunk-io.js，留出首屏包体积余量，同时保留完全一致的接口。
 * @module io-lazy
 */
import { loadChunk } from "./chunk.js";
import { Chess } from "./chess.js";
import { ChessDialog } from "./dialog.js";
import { ChessEditor } from "./editor.js";
import { ChessTree } from "./game-tree.js";
import { ChessHost } from "./host.js";
import { ChessPgnParser } from "./pgn-parser.js";
import { ChessPgn } from "./pgn.js";
import { ChessLibrary } from "./library.js";
import { tdot } from "./tdot.js";

/**
 * @param {object} d the bag io.js's createIO() takes
 */
export function createIOLazy(d) {
  const state = { real: null, loading: null };
  const bag = Object.assign({ Chess, ChessDialog, ChessEditor, ChessTree, ChessHost, ChessPgnParser, ChessPgn, tdot, ChessLibrary }, d);

  function ensure() {
    if (state.real) return Promise.resolve(state.real);
    if (!state.loading) {
      state.loading = loadChunk("chunk-io.js", "createIO").then(
        (create) => (state.real = create(bag)),
        (err) => { state.loading = null; throw err; },
      );
    }
    return state.loading;
  }

  for (const id of ["learning-export", "alldata-export", "backup-import"]) {
    const btn = d.doc.getElementById(id);
    if (!btn) continue;
    btn.onclick = () => { ensure().then(() => { if (btn.onclick) btn.onclick(); }, () => {}); };
  }

  function pgnFileName() {
    const dt = new Date();
    const p = (n) => String(n).padStart(2, "0");
    return "chess-" + dt.getFullYear() + p(dt.getMonth() + 1) + p(dt.getDate()) +
      p(dt.getHours()) + p(dt.getMinutes()) + p(dt.getSeconds()) + ".pgn";
  }

  function savedToast(name, path, revealed) {
    if (revealed) d.toast(d.tf("msg.export.doneN", [name]));
    else d.toast(d.tf("msg.export.doneAtN", [path]), "fix");
  }

  function finishPick(i) {
    if (state.real) state.real.finishPick(i);
  }

  const forward = (name) => (...a) => ensure().then((io) => io[name](...a));
  return {
    pgnFileName,
    savedToast,
    finishPick,
    copyText: forward("copyText"),
    copyPgn: (okMsg) => ensure().then((io) => io.copyText(io.pgnForExport(), okMsg)),
    exportText: forward("exportText"),
    pgnText: forward("pgnForExport"),
    downloadPgn: forward("downloadPgn"),
    pickFromList: forward("pickFromList"),
    importPgnText: forward("importPgnText"),
    pastePgn: forward("pastePgn"),
    toastReadFailure: forward("toastReadFailure"),
    openPgnFile: forward("openPgnFile"),
    openPaths: forward("openPaths"),
  };
}
