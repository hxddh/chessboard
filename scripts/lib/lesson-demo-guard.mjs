/**
 * 27.0 (review-26.0 §5.2, 先做后看): no practice task plays its own solution
 * when it is first entered. Through 26.0 the lesson runner set `wantDemo` on
 * a first visit and 48 of the 96 base lessons (and every advanced one) opened
 * by playing their first task's answer. The runner's rule now: the demo plays
 * when 演示 is pressed, or after a second miss (learnRegisterMiss).
 *
 * Read off trainer/lessons.js's source, so the static suite
 * (scripts/test/trainer.mjs) and scripts/verify-lessons.mjs hold the same
 * line without a browser. Returns what breaks it; [] when it holds.
 * @param {string} src trainer/lessons.js
 * @returns {string[]}
 */
export function entryDemoProblems(src) {
  const bad = [];
  // every run's state starts with no demo wanted
  const inits = [...src.matchAll(/wantDemo:\s*([^,}]+)/g)].map((m) => m[1].trim());
  if (!inits.length) bad.push("no run state names wantDemo");
  for (const v of inits) if (v !== "false") bad.push("a run starts with wantDemo: " + v);
  // the one place that asks for it is the 演示 button
  const btn = /getElementById\("lesson-demo"\)\.onclick = \(\) => \{[\s\S]*?\n {4}\};/.exec(src);
  const inBtn = (i) => !!btn && i > btn.index && i < btn.index + btn[0].length;
  for (const m of src.matchAll(/wantDemo\s*=\s*([^;]+);/g)) {
    if (m[1].trim() !== "false" && !inBtn(m.index)) bad.push("wantDemo set to " + m[1].trim() + " outside the 演示 button");
  }
  // and a miss's demo waits for the second one
  const miss = /function learnRegisterMiss\(\) \{([\s\S]*?)\n {2}\}/.exec(src);
  if (!miss || !/misses < 2/.test(miss[1])) bad.push("learnRegisterMiss no longer waits for the second miss");
  // 28.0 M2 (Option A): first miss must give a non-spoiling direction nudge, holding authored retry until second miss
  if (!/const firstMiss = store\.session\.learn\.misses === 0;/.test(src) || !/firstMiss \? nonSpoilerNudge\(task\) : authored/.test(src)) {
    bad.push("first miss no longer holds authored retry behind nonSpoilerNudge");
  }
  return bad;
}
