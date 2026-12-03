#!/usr/bin/env node
/**
 * release-gate.mjs — no release without this version's real-machine
 * checklist walked (26.0, review-25.4-and-v26-plan 已定第 5 条).
 *
 * 24.0, 25.0, 25.1, 25.2, 25.3 and 25.4 each shipped the day they were done,
 * and not one of their six sections in docs/manual-check.md was walked: the
 * checklist was left to memory. release.yml's preflight runs this with the
 * tag and the `manual_checked` input, and fails unless
 *
 *   1. `manual_checked` is the tag itself — typed again by whoever walked it;
 *   2. docs/manual-check.md has the version's section, `## X.Y 真机核对…`;
 *   3. inside it, a filled record line for exactly this tag:
 *        记录 vX.Y.Z：<date · machines · who · result>
 *      — not left as the template's （未填）, blanks or boxes.
 *
 * From 26.0 on. An older tag (a 25.4.x fix) needs only (1): the rule was
 * made for 26.0, and 25.x's sections have no record lines to hold it to.
 *
 *   node scripts/release-gate.mjs --tag v26.0.0 --checked v26.0.0 [--file docs/manual-check.md]
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
/** The first version the record line is required for. */
export const GATE_FROM = 26;
/** What a record line still left as the template looks like. */
const UNFILLED = /未填|待填|_{3,}|☐|TODO|\.\.\.|…/;

/**
 * @param {string} text docs/manual-check.md
 * @param {string} tag the release tag, vX.Y.Z
 * @param {string} checked the manual_checked input
 * @returns {{ok: boolean, why: string}}
 */
export function gate(text, tag, checked) {
  const t = String(tag || "").trim();
  const m = /^v(\d+)\.(\d+)\.(\d+)$/.exec(t);
  if (!m) return { ok: false, why: "tag 不是 vX.Y.Z：" + JSON.stringify(t) };
  if (String(checked || "").trim() !== t) {
    return { ok: false, why: "manual_checked 是 " + JSON.stringify(String(checked || "").trim()) + "，要与 tag（" + t + "）相同：输入它的人走过了这一版的真机清单" };
  }
  if (Number(m[1]) < GATE_FROM) return { ok: true, why: t + " 早于 " + GATE_FROM + ".0，只核对 manual_checked" };
  const series = m[1] + "." + m[2];
  const lines = String(text).replace(/\r\n/g, "\n").split("\n");
  const start = lines.findIndex((l) => l.startsWith("## " + series + " 真机核对"));
  if (start < 0) return { ok: false, why: "docs/manual-check.md 没有「## " + series + " 真机核对」这一节" };
  let end = lines.findIndex((l, i) => i > start && l.startsWith("## "));
  if (end < 0) end = lines.length;
  const want = "记录 " + t + "：";
  const rec = lines.slice(start, end).map((l) => l.replace(/^\s*(?:[-*]\s+)?/, "")).find((l) => l.startsWith(want));
  if (!rec) return { ok: false, why: "「## " + series + " 真机核对」里没有「" + want + "…」这一行" };
  const filled = rec.slice(want.length).trim();
  if (filled.length < 10 || UNFILLED.test(filled)) return { ok: false, why: "「" + want + "」这一行还没填：" + JSON.stringify(filled) };
  return { ok: true, why: rec };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const argv = process.argv.slice(2);
  const opt = (name) => (argv.includes(name) ? argv[argv.indexOf(name) + 1] : null);
  const file = opt("--file") || path.join(ROOT, "docs", "manual-check.md");
  const r = gate(fs.readFileSync(file, "utf8"), opt("--tag"), opt("--checked"));
  if (!r.ok) {
    console.error("FAIL: 真机清单闸门：" + r.why);
    process.exit(1);
  }
  console.log("ok: 真机清单闸门：" + r.why);
}
