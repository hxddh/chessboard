/**
 * Maia-2 spike: the positions every measurement uses — the repo's own
 * labelled fixture (scripts/fixtures/human-positions.json: Lichess CC0,
 * rated ≥ 3 min, both players in the band, one position per game from
 * plies 10–59, the move the person played). `per` positions per band, taken
 * evenly through the band's 400, so 40 → the 200-position set.
 *
 *   node scripts/spike/maia2/positions.mjs [per] > positions.json   (for the Python side)
 */
import fs from "fs";
import path from "path";
import { loadAppModules, ROOT } from "../../lib/app-module.mjs";

export const ctx = loadAppModules(["src/web/js/chess.js", "src/web/js/human/lc0-tables.js", "src/web/js/human/maia-net.js"]);
const { Chess } = ctx;

export function loadPositions(per = 40) {
  const fx = JSON.parse(fs.readFileSync(path.join(ROOT, "scripts/fixtures/human-positions.json"), "utf8"));
  const out = [];
  for (const [band, list] of Object.entries(fx.bands)) {
    const step = list.length / per;
    for (let k = 0; k < per; k++) {
      const row = list[Math.floor(k * step)];
      const c = new Chess();
      const fens = [c.fen()];
      for (const u of row.moves.split(" ")) { c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }); fens.push(c.fen()); }
      const legal = c.moves({ verbose: true }).map((m) => m.from + m.to + (m.promotion || ""));
      out.push({ band: Number(band), site: row.site, fen: c.fen(), fens, legal, human: row.human });
    }
  }
  return out;
}

if (process.argv[1] && process.argv[1].endsWith("positions.mjs")) {
  const per = Number(process.argv[2] || 40);
  process.stdout.write(JSON.stringify(loadPositions(per).map(({ band, site, fen, legal, human }) => ({ band, site, fen, legal, human }))));
}
