#!/usr/bin/env node
/**
 * release-jobs-gate.mjs — nothing is published unless every job of this run
 * really passed (33.0).
 *
 * release.yml's `publish` is held back by `needs.*.result`. On the v33.0.0
 * attempts (run 51344658444, attempts 2 and 3) both macOS jobs were cancelled
 * because no runner took them, and `publish` started all the same: a
 * cancellation inside a called workflow did not reach `needs` as one. Only
 * the missing macOS package stopped it. Had the package been built and the
 * automation cancelled, the release would have gone out unchecked. So
 * `publish` first reads the run's own job list and stops unless
 *
 *   1. every job in REQUIRED is there and is `success`;
 *   2. every other job is `success`, or `skipped` where skipping is by design
 *      (MAY_SKIP).
 *
 * The job list is the run's latest attempt, which carries over the jobs that
 * passed in an earlier one, so "re-run failed jobs" still works.
 *
 *   node scripts/release-jobs-gate.mjs   (in release.yml: GH_TOKEN, GITHUB_REPOSITORY, GITHUB_RUN_ID)
 */
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

/** The job this runs in: it is still in progress. */
const SELF = "publish";
/** `<job in release.yml> / <job in the called build workflow>`. */
export const REQUIRED = [
  "build-macos / build",
  "build-macos / automation (not released)",
  "build-windows / build",
  "build-windows / automation (not released)",
];
/** `static` and `browser` when `reuse` found them green on this commit; the
 *  called workflows' own `publish`, which only runs on a hand dispatch. */
const MAY_SKIP = /^(?:static$|browser(?: \(|$)|build-(?:macos|windows) \/ publish$)/;

/**
 * @param {{name: string, status: string, conclusion: string|null}[]} jobs
 * @returns {string[]} what is wrong; empty when the release may go on
 */
export function badJobs(jobs) {
  const bad = REQUIRED.filter((n) => !jobs.some((j) => j.name === n)).map((n) => n + "：没有这个任务");
  for (const j of jobs) {
    if (j.name === SELF || j.conclusion === "success") continue;
    if (j.conclusion === "skipped" && MAY_SKIP.test(j.name)) continue;
    bad.push(j.name + "：" + (j.conclusion || j.status));
  }
  return bad;
}

/** Every page of the run's jobs. The API answers 502 now and then. */
async function runJobs(repo, run) {
  const jobs = [];
  for (let page = 1; ; page++) {
    let r;
    for (let tries = 1; ; tries++) {
      try {
        r = JSON.parse(execFileSync("gh", ["api", `repos/${repo}/actions/runs/${run}/jobs?filter=latest&per_page=100&page=${page}`], { encoding: "utf8", maxBuffer: 1 << 26 }));
        break;
      } catch (e) {
        if (tries === 5) throw e;
        await new Promise((ok) => setTimeout(ok, 5000));
      }
    }
    jobs.push(...r.jobs);
    if (!r.jobs.length || jobs.length >= r.total_count) return jobs;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const jobs = await runJobs(process.env.GITHUB_REPOSITORY, process.env.GITHUB_RUN_ID);
  const bad = badJobs(jobs);
  if (bad.length) {
    console.error("FAIL: 有任务没通过，不发布：\n  " + bad.join("\n  "));
    process.exit(1);
  }
  console.log("ok: 本次运行的 " + (jobs.length - 1) + " 个任务都通过，或按设计跳过");
}
