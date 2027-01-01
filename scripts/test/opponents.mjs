/**
 * Sparring personalities and the opponents: the ladder, the personas, the
 * engine's clock and the measured strength of the rungs that ship.
 *
 * Part of scripts/test-chess.mjs, which runs every module here in order.
 */
import fs from "fs";
import path from "path";
import { assert, root, ctx, Chess, loadModule, allAppSource, srcOf } from "./harness.mjs";

export async function run() {
  // Sparring personalities. `pick` is pure — candidates in, one of them out —
  // so the whole contract is testable without ever starting the engine.
  {
    loadModule(ctx, "src/web/js/persona.js");
    const P = ctx.ChessPersona;
    assert(P && typeof P.pick === "function", "persona module loaded");
    assert(P.IDS[0] === "off", "\"off\" is the first personality, i.e. the default");

    // A knight on f3 with a free pawn on e5 to take, or quiet developing moves.
    const fen = "rnbqkb1r/pppp1ppp/5n2/4p3/8/5N2/PPPPPPPP/RNBQKB1R w KQkq - 0 1";
    const cands = [
      { uci: "d2d4", score: 30 },     // best, quiet
      { uci: "f3e5", score: -60 },    // grabs the pawn, slightly worse
      { uci: "b1c3", score: 10 },     // develops a knight
      { uci: "f1c4", score: 5 },      // develops a bishop
      { uci: "d1e2", score: -20 },    // early queen move
    ];
    assert(P.pick(fen, cands, "greedy", Chess) === "f3e5",
      "the greedy personality takes the pawn");
    assert(["b1c3", "f1c4"].includes(P.pick(fen, cands, "principled", Chess)),
      "the by-the-book personality develops a piece");
    assert(P.pick(fen, cands, "off", Chess) === null,
      "\"off\" leaves the engine's own choice alone");

    // The safety rails, which are the whole reason a personality is playable.
    const wild = [{ uci: "d2d4", score: 30 }, { uci: "f3e5", score: -900 }];
    assert(P.pick(fen, wild, "greedy", Chess) !== "f3e5",
      "no personality follows a capture that is far outside its slack");
    const mating = [{ uci: "d2d4", score: 99999 }, { uci: "f3e5", score: 10 }];
    assert(P.pick(fen, mating, "greedy", Chess) === null,
      "a forced mate is never traded away for a capture");
    assert(P.pick(fen, [{ uci: "d2d4", score: 30 }], "greedy", Chess) === null,
      "one candidate is no choice at all");
    // v8-0-plan B4: given the rung's own choice, a style picks nothing better
    // than it — red before B4: a styled UCI_Elo rung played far above itself
    {
      const own = [{ uci: "d2d4", score: 30 }, { uci: "b1c3", score: 10 }, { uci: "f1c4", score: 5 }, { uci: "d1e2", score: -20 }];
      const got = P.pick(fen, own, "principled", Chess, -20);
      assert(got === null || got === "d1e2", "B4: a style never picks a better move than the rung's own (" + got + ")");
      assert(["b1c3", "f1c4"].includes(P.pick(fen, own, "principled", Chess, 10)), "B4: …and still has a say among moves as good as it");
    }

    // 42.1: a principled player opens with either centre pawn: the two are equal
    // to the style, so the net's draw between them stands (it was always 1.e4)
    {
      const start = new Chess(), like = (uci) => { const a = new Chess(); const mv = a.move({ from: uci.slice(0, 2), to: uci.slice(2) }); return P.score("principled", mv, a, start); };
      assert(like("e2e4") === like("d2d4") && like("d2d4") === like("g1f3") && like("g1f3") > like("b1c3") && like("g1f3") > like("h2h4"), "42.1: 1.e4, 1.d4 and 1.Nf3 please a principled player alike, and more than the rest");
    }

    // 42.1: …and no style has a taste in an ending against a bare king
    {
      const of = (fen) => { const before = new Chess(fen), a = new Chess(fen), mv = a.move({ from: "a1", to: "a8" }); return P.score("attacker", mv, a, before); };
      assert(of("4k3/8/4K3/8/8/8/8/R7 w - - 0 1") === 0 && of("4k1n1/8/4K3/8/8/8/8/R7 w - - 0 1") > 0, "42.1: an attacker's check is worth nothing against a lone king, and something while a piece stands");
    }

    // 19.0 S5: a style is chosen by choosing the opponent who plays it — the
    // 陪练风格 row is gone, so no button names a style on its own, and every
    // style a persona plays is one persona.js knows
    const htmlP = fs.readFileSync(path.join(root, "src/web/index.html"), "utf8");
    assert(!/data-persona="/.test(htmlP) && !htmlP.includes('id="row-persona"'),
      "S5: no 陪练风格 row and no style button of its own");
    loadModule(ctx, "src/web/js/i18n.js");
    const dict = ctx.ChessI18n.DICT;
    for (const lang of Object.keys(dict)) {
      const missing = P.IDS.filter((id) => !("persona." + id in dict[lang]));
      assert(missing.length === 0, lang + " names every personality");
    }
  }

  // v8-0-plan B4: the opponents — the ladder, the personas, the engine's clock
  // plan, when it resigns and offers a draw, and the player's engine-game
  // rating. opponents.js and time-control.js are pure, so all of it is checked
  // here without an engine; scripts/test-ladder.mjs is the measurement.
  {
    loadModule(ctx, "src/web/js/engine.js");
    loadModule(ctx, "src/web/js/opponents.js");
    loadModule(ctx, "src/web/js/time-control.js");
    loadModule(ctx, "src/web/js/icons.js");
    const O = ctx.Opponents, TC = ctx.TimeControl, E = ctx.ChessEngine;
    assert(O && TC && E, "B4: opponents.js and time-control.js load");
    // 31.0 (P3): at the last ticks the net is not asked — it could not answer in time
    assert(E.netBudget(0) === 0 && E.netBudget(15) === -1 && E.netBudget(20) === -1 && E.netBudget(21) === 1 && E.netBudget(120) === 100 && E.netBudget(1000) === 500,
      "31.0: Maia's share of the clock's ceiling — none asked for at ≤ 20 ms, the 25.4 split above it");

    // the ladder: one list, and it is the app's
    const appIds = /const DIFF_IDS = \[([^\]]*)\]/.exec(allAppSource);
    const appList = appIds ? [...appIds[1].matchAll(/"([a-z]+)"/g)].map((m) => m[1]) : [];
    assert(JSON.stringify(appList) === JSON.stringify(O.LEVELS),
      "B4: the ladder in opponents.js is app.js's DIFF_IDS, rung for rung (" + O.LEVELS.join(",") + ")");
    assert(O.LEVELS.every((id) => E.TIERS[id]), "B4: every rung has engine settings");
    const between = O.LEVELS.slice(O.LEVELS.indexOf("casual") + 1, O.LEVELS.indexOf("easy"));
    assert(between.length >= 3 && between.length <= 5 && between.every((id) => E.TIERS[id].winT > 0 && E.TIERS[id].depth),
      "B4: 3–5 rungs between 休闲 and 初级 (v8-1-plan T1 added one), each depth-limited and sampling by win-chance loss (" + between.join(",") + ")");
    // v8-1-plan T1: from 初级 up, Stockfish's own UCI_Elo searched to the depth
    // it picks its move at (1 + its Skill level: deeper changes nothing but the
    // time), then node-limited full strength, then 不限档
    {
      const up = O.LEVELS.slice(O.LEVELS.indexOf("easy"), O.LEVELS.indexOf("extreme"));
      const lvl = (elo) => { const e = (elo - 1320) / 1870; return Math.min(19, Math.max(0, ((37.2473 * e - 40.8525) * e + 22.2944) * e - 0.311438)); };
      const elo = up.filter((id) => E.TIERS[id].elo != null), nodes = up.filter((id) => E.TIERS[id].nodes);
      // (the plan expected 8–10 between 初级 and 不限档 and 1–2 by nodes; the
      // games asked for 13, four by nodes — docs/v8-1-plan.md §9 M3)
      assert(up.length >= 8 && elo.length + nodes.length === up.length && nodes.length >= 1 &&
        up.indexOf(nodes[0]) === elo.length && nodes.every((id, i) => i === 0 || E.TIERS[id].nodes > E.TIERS[nodes[i - 1]].nodes),
        "T1: from 初级 up to 不限档, UCI_Elo rungs, then node-limited ones in growing counts (" + up.join(",") + ")");
      const off = elo.filter((id) => E.TIERS[id].depth !== 1 + Math.floor(lvl(E.TIERS[id].elo)) || !E.TIERS[id].minMs);
      assert(off.length === 0, "T1: each UCI_Elo rung searches to its pick depth, and holds its reply like a depth rung" + (off.length ? " — " + off : ""));
      assert(E.searchCmd({ depth: 3 }, Math.random) === "go depth 3" && E.searchCmd({ movetime: 700 }, Math.random) === "go movetime 700" &&
        E.searchCmd({ nodes: 10000 }, () => 0) === "go nodes 8500" && E.searchCmd({ nodes: 10000 }, () => 1) === "go nodes 11500" &&
        // (no floor: analysis's nodesFor floor of 1000 once turned a 400-node rung into a fixed 1000)
        E.searchCmd({ nodes: 400 }, () => 0.5) === "go nodes 400",
        "T1: a node rung's count is drawn ±15% a move, so the same moves do not get the same game");
    }
    assert(between.every((id) => E.TIERS[id].skill <= 5), "B4: …at a low Skill Level");
    {
      assert(O.LEVELS.every((id) => typeof O.EN_NAME[id] === "string"), "B4: every rung has a PGN name");
    }

    // the win-chance draw: the best line most often, a blunder rarely, and a
    // forced mate never thrown away
    {
      let seed = 7;
      const rng = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
      const list = [{ uci: "a2a3", score: 20 }, { uci: "b2b3", score: 0 }, { uci: "c2c3", score: -40 }, { uci: "d2d4", score: -600 }];
      const tier = { winT: 8 };
      const tally = {};
      for (let i = 0; i < 2000; i++) { const u = E.pickCandidate(list, tier, rng); tally[u] = (tally[u] || 0) + 1; }
      assert(tally.a2a3 > tally.b2b3 && tally.b2b3 > (tally.c2c3 || 0) && (tally.d2d4 || 0) < 20,
        "B4: winT sampling favours the best, and a piece-losing move is rare (" + JSON.stringify(tally) + ")");
      assert(E.pickCandidate([{ uci: "a2a3", score: 99990 }, { uci: "b2b3", score: 0 }], tier, rng) === "a2a3",
        "B4: …and never trades a found mate away");
      // a style chooses only among moves as good as the one drawn
      const lean = [0, 0, 500, 900];
      const styled = {};
      for (let i = 0; i < 2000; i++) { const u = E.pickCandidate(list, tier, rng, lean); styled[u] = (styled[u] || 0) + 1; }
      assert((styled.d2d4 || 0) < 20,
        "B4: a style's lean does not reach a move far worse than the one drawn (" + JSON.stringify(styled) + ")");
      assert(Math.abs(E.winPct(0) - 50) < 1e-9 && E.winPct(300) > 70 && E.winPct(-300) < 30, "B4: win chance is Lichess's curve");
    }

    // personas: one per rung (v8-1-plan T1: 8–12 until the ladder was re-stepped), a style persona.js knows, an icon icons.js draws
    assert(O.PERSONAS.length === O.LEVELS.length, "B4: a persona for every rung (" + O.PERSONAS.length + ")");
    // 9.0 S2: the dialog shows eight personas, the ladder around the pick —
    // in ladder order, so a window of the list is a stretch of the ladder
    assert(O.PERSONAS.every((p, i) => i === 0 || O.LEVELS.indexOf(p.level) > O.LEVELS.indexOf(O.PERSONAS[i - 1].level)),
      "S2: the personas run in ladder order, so five in a row are neighbours");
    // 33.0: all of them, in the ladder's six bands — nothing to unfold
    assert(!/SHOWN|op-all/.test(fs.readFileSync(path.join(root, "src/web/js/opponents-ui.js"), "utf8")),
      "33.0: the dialog shows every opponent (five with the rest folded through 32.0)");
    assert(new Set(O.PERSONAS.map((p) => p.level)).size === O.PERSONAS.length && O.PERSONAS.every((p) => O.LEVELS.includes(p.level)),
      "B4: each persona is its own rung of the ladder");
    assert(O.PERSONAS.every((p) => ctx.ChessPersona.IDS.includes(p.style)), "B4: each persona's style is one persona.js plays");
    assert(new Set(O.PERSONAS.map((p) => p.icon)).size === O.PERSONAS.length &&
      O.PERSONAS.every((p) => ctx.ChessIcons.NAMES ? ctx.ChessIcons.NAMES.includes(p.icon) : /\S/.test(p.icon)),
      "B4: every persona has its own avatar icon");
    {
      const icons = fs.readFileSync(path.join(root, "src/web/js/icons.js"), "utf8");
      const missing = O.PERSONAS.filter((p) => !icons.includes('"' + p.icon + '": ['));
      assert(missing.length === 0, "B4: …drawn from icons.js's own shapes" + (missing.length ? " — missing " + missing.map((p) => p.icon) : ""));
    }
    assert(O.personaFor("easy", "off") && O.personaFor("easy", "off").level === "easy" && O.personaFor("easy", "greedy") === null,
      "B4: a (rung, style) pair is a persona or a combination of one's own");
    loadModule(ctx, "src/web/js/i18n.js");
    // the personas' words are content (opponents-lines.js, in the chunk), held
    // to what the dictionary checks hold keys to
    loadModule(ctx, "src/web/js/opponents-lines.js");
    const LINES = ctx.OP_LINES;
    loadModule(ctx, "src/web/js/end-lines.js"); // 37.0: how the game ended, held to the same rules
    const ENDS = ctx.END_WORDS, endOf = (lang) => Object.values(ENDS[lang] || {});
    assert(new Set(Object.values(ENDS).map((v) => Object.keys(v).join())).size === 1 && Object.keys(ENDS).sort().join() === Object.keys(LINES).sort().join(), "37.0: the ending lines come whole in every language");
    assert(JSON.stringify(Object.keys(LINES).sort()) === JSON.stringify(Object.keys(ctx.ChessI18n.DICT).sort()),
      "B4: the persona lines come in every interface language (" + Object.keys(LINES) + ")");
    for (const lang of Object.keys(LINES)) {
      const T = LINES[lang];
      const gaps = O.PERSONAS.filter((p) => !T[p.id] || !T[p.id].name || !T[p.id].hello).map((p) => p.id)
        .concat(["say"].filter((k) => !T[k]));
      assert(gaps.length === 0, "B4: " + lang + " names every persona and gives it its line" + (gaps.length ? " — " + gaps.slice(0, 4) : ""));
      if (lang !== "zh-CN") {
        const same = O.PERSONAS.filter((p) => p.id !== "fish" && T[p.id].hello === LINES["zh-CN"][p.id].hello);
        assert(same.length === 0, "B4: " + lang + " persona lines are translated");
      }
      if (lang === "zh-CN") {
        const half = Object.values(T).flatMap((v) => (typeof v === "string" ? [v] : [v.hello])).concat(endOf(lang)).filter((x) => /[\u4e00-\u9fff][,;:?!]|[,;:?!][\u4e00-\u9fff]/.test(x));
        assert(half.length === 0, "B4: the Chinese persona lines use full-width punctuation" + (half.length ? " — " + half[0] : ""));
      }
      // 7.8's rule: facts, not feelings — no line judges the player or has the
      // machine feel something about the game
      const JUDGE = lang === "en" ? /\b(good|great|nice|well played|brilliant|bad|poor|terrible|happy|sad|sorry|enjoy|fun|love|hate|luck)\b/i
        : lang === "ja" ? /(すごい|素晴らし|上手|下手|残念|楽しい|嬉しい|悲しい|ごめん|頑張)/ : /(好棋|漂亮|厉害|精彩|可惜|遗憾|开心|高兴|难过|抱歉|加油|运气|真棒|太好)/;
      const judged = O.PERSONAS.map((p) => T[p.id].hello).concat(endOf(lang)).filter((s) => JUDGE.test(s || ""));
      assert(judged.length === 0, "B4: " + lang + " persona lines state facts only (7.8)" + (judged.length ? " — " + judged[0] : ""));
    }

    // --- v9-0-plan S6: the interface speaks the player's words ---------------
    // 8.4 told the player 「Stockfish 限制在 UCI_Elo 1700」, 「置换表」,
    // 「MultiPV 6」, 「（120ms/步）」, 「结论已查 Syzygy 残局库核对」, 「7.6 以前的
    // 合成音」 and 「1500?」 — engine settings, version numbers and a statistic's
    // error bar, where the player wanted to know what the thing does for them.
    // Nothing user-facing — the three dictionaries, the persona lines, the
    // fallback text and tooltips in index.html — may say these again. The
    // register is for a key in the 高级 (engine) settings group that truly needs
    // one of the words in its tooltip; it may only shrink (S6 left it empty).
    {
      const TECH = /UCI_Elo|UCI_LimitStrength|MultiPV|Syzygy|ms\/步|ms\/move|\d\s?ms\b|毫秒|ミリ秒|\bnodes?\b|节点|ノード|置换表|置換表|hash table|ハッシュ表|\d\.\d+\s?(以前|之前|より前)|before \d\.\d|实测|実測|measured:|一半重合|agree about half|一致するのは約半分|±\{\d\}/i;
      // v10-0-plan E5: the register S6 emptied is gone — none is the rule
      const leaks = [];
      for (const [lang, dict] of Object.entries(ctx.ChessI18n.DICT)) {
        for (const [k, v] of Object.entries(dict)) {
          if (!TECH.test(v)) continue;
          leaks.push(lang + " " + k + ": " + v);
        }
      }
      for (const [lang, T] of Object.entries(LINES)) {
        for (const p of O.PERSONAS) if (TECH.test(T[p.id].hello)) leaks.push(lang + " op." + p.id + ".hello: " + T[p.id].hello);
        for (const line of endOf(lang)) if (TECH.test(line)) leaks.push(lang + " end: " + line);
      }
      // index.html's own text and tooltips, outside comments and scripts
      const html = fs.readFileSync(path.join(root, "src/web/index.html"), "utf8")
        .replace(/<!--[\s\S]*?-->/g, "").replace(/<script[\s\S]*?<\/script>/g, "").replace(/<style[\s\S]*?<\/style>/g, "");
      for (const m of html.matchAll(/\s(?:title|aria-label|placeholder)="([^"]*)"|>([^<>]+)</g)) {
        const s = m[1] != null ? m[1] : m[2];
        if (TECH.test(s)) leaks.push("index.html: " + s.trim());
      }
      for (const l of leaks) console.error("  implementation detail on screen — " + l);
      assert(leaks.length === 0, "S6: no engine settings, version numbers or error bars in the interface's words" + (leaks.length ? " — " + leaks.length + " leak(s)" : ""));

      // one thing, one number: a persona's lines and a rung's tooltip quote
      // the rating the card shows (opponents.js, measured), never another
      const TIP_OF = { easy: "tip.diffEasy", normal: "tip.diffNormal", hard: "tip.diffHard", casual: "tip.casual" };
      const wrong = [];
      for (const p of O.PERSONAS) {
        const want = String(O.shownOf(p.level));
        const texts = Object.entries(LINES).map(([lang, T]) => [lang + " op." + p.id + ".hello", T[p.id].hello])
          .concat(Object.entries(ctx.ChessI18n.DICT).map(([lang, d]) => { const k = TIP_OF[p.level] || "tip.diff." + p.level; return [lang + " " + k, d[k] || ""]; }));
        for (const [where, s] of texts) {
          for (const m of s.replace(/(\d),(\d{3})/g, "$1$2").matchAll(/(?<![\d.])\d{3,4}(?![\d.])/g)) {
            if (m[0] !== want) wrong.push(where + " says " + m[0] + ", the card says " + want);
          }
        }
      }
      for (const w of wrong) console.error("  " + w);
      assert(wrong.length === 0, "S6: every rating a persona line or rung tooltip quotes is the one on its card" + (wrong.length ? " — " + wrong.length + " differ" : ""));

      // a provisional rating says so in words; it is not a number with a 「?」
      const provSrc = ["src/web/js/opponents-ui.js", "src/web/js/trainer/puzzle-rating.js", "src/web/js/trainer/puzzle-modes.js",
        "src/web/js/trainer/visual-modes.js", "src/web/js/trainer/puzzles.js"]
        .map((f) => [f, fs.readFileSync(path.join(root, f), "utf8")]);
      const marked = provSrc.filter(([, s]) => /(isProvisional\([^)]*\)|\.provisional|\.rd > \d+)\s*\?\s*"\?"/.test(s)).map(([f]) => f);
      assert(marked.length === 0, "S6: a provisional rating reads 暂定 / Provisional / 暫定, not 「1500?」" + (marked.length ? " — " + marked : ""));
      for (const [lang, want] of [["zh-CN", "暂定"], ["en", "Provisional"], ["ja", "暫定"]]) {
        assert(new RegExp(want, "i").test(ctx.ChessI18n.DICT[lang]["rating.prov"] || ""), "S6: " + lang + " calls a provisional rating " + want);
      }
      // the two ratings have one name each (M0): 对局等级分 and 谜题等级分
      const NAMES = { "zh-CN": ["对局等级分", "谜题等级分", /评级/], en: ["Game rating", "Puzzle rating", /(?!)/], ja: ["対局レーティング", "パズルレーティング", /パズルのレーティング|問題レーティング|エンジン戦のレーティング/] };
      for (const [lang, [game, puzzle, old]] of Object.entries(NAMES)) {
        const d = ctx.ChessI18n.DICT[lang];
        assert(d["me.gameRating"] === game && d["rec.rating"] === puzzle, "S6: " + lang + " names the ratings " + game + " / " + puzzle + " (" + d["me.gameRating"] + " / " + d["rec.rating"] + ")");
        const stale = Object.entries(d).filter(([, v]) => old.test(v)).map(([k]) => k);
        assert(stale.length === 0, "S6: " + lang + " has no other name for a rating left" + (stale.length ? " — " + stale.slice(0, 5) : ""));
      }
      // and the strongest rung has one name: its label is what the endgame
      // camp calls its engine, and what index.html's fallback text says
      for (const [lang, d] of Object.entries(ctx.ChessI18n.DICT)) {
        assert(d["eg.engine"].includes(d["diff.extreme"]), "S6: " + lang + " endgame engine is the top rung by name (" + d["eg.engine"] + " / " + d["diff.extreme"] + ")");
        // 8.4's achievement called it a fourth thing: 「极限」 / "Max level" / 「最強」
        assert(d["ach.extreme-win.d"].includes(d["diff.extreme"]), "S6: " + lang + " achievement names the top rung as the button does (" + d["ach.extreme-win.d"] + ")");
      }

    }

    // the clock: presets, a custom control in its own id, and nothing else
    assert(TC.parse("15+10").base === 900 && TC.parse("15+10").inc === 10 && TC.parse("30").base === 1800 && TC.parse("30").inc === 0,
      "B4: 15+10 and 30+0 are presets");
    assert(TC.parse("c20+5").base === 1200 && TC.parse("c20+5").inc === 5 && TC.isCustom("c20+5") && !TC.isCustom("5+3"),
      "B4: a custom control is c<minutes>+<increment>");
    assert(TC.parse("c0+5") === null && TC.parse("c181+0") === null && TC.parse("c10+61") === null && TC.parse("off") === null && TC.parse("toString") === null,
      "B4: …inside its bounds, and nothing else parses");
    assert(TC.customId(999, -3) === "c180+0" && TC.customId("7", "2") === "c7+2",
      "B4: custom ids are clamped into bounds");

    // the engine on a clock: search capped at the rung's calibrated movetime,
    // pace growing with the clock up to its own cap, never past a 20th of it
    {
      const easy = E.TIERS.extreme; // (v8-1-plan T1: the one movetime rung left)
      const blitz = O.thinkPlan(easy, 180000, 0), rapid = O.thinkPlan(easy, 1800000, 0), low = O.thinkPlan(easy, 4000, 0);
      assert(blitz.search <= easy.movetime && rapid.search === easy.movetime,
        "B4: a long control does not search past the rung's calibrated movetime (" + blitz.search + " / " + rapid.search + ")");
      assert(rapid.pace > blitz.pace && rapid.pace <= O.PACE_CAP_MS, "B4: …but its pace grows with the clock, up to the cap (" + blitz.pace + " → " + rapid.pace + ")");
      assert(low.search < easy.movetime && low.pace <= 4000 / 20, "B4: short of time it searches less and does not stall (" + low.search + " / " + low.pace + ")");
      assert(O.thinkPlan(easy, 10000, 10000).search > O.thinkPlan(easy, 10000, 0).search, "B4: the increment counts");
      const d = O.thinkPlan(E.TIERS.beginner, 600000, 0);
      assert(d.search === 0 && d.pace > 0, "B4: a depth rung is not given a movetime, only a pace");
      // M3 评审: …but a ceiling from the clock, so a deep rung on a nearly flagged 1+0 cannot outlast it
      // 25.4: under 4.8 s without increment a depth rung's ceiling falls
      // below the 120 ms pace floor — the pace, and the most a reply may be
      // held, stay under the ceiling, on every clock down to the last second
      const over = [];
      for (let ms = 1000; ms <= 6000; ms += 100) for (const id of ["beginner", "normal", "master"]) {
        const pl = O.thinkPlan(E.TIERS[id], ms, 0);
        if (pl.pace > pl.ceil || pl.most > pl.ceil || pl.most > ms / 20 || pl.pace > pl.most) over.push(id + "@" + ms + ":" + pl.pace + "/" + pl.most + "/" + pl.ceil);
      }
      assert(over.length === 0, "25.4: in time trouble a depth rung's pace and `most` never pass its ceiling" + (over.length ? " — " + over.slice(0, 4).join(", ") : ""));
      const long = O.thinkPlan(easy, 1800000, 0);
      assert(long.most === O.PACE_CAP_MS && long.pace <= long.most, "25.4: in a long game the most a reply may be held is the pace cap (" + long.most + ")");
      const flag = O.thinkPlan(E.TIERS.master, 2000, 0);
      assert(flag.ceil > 0 && flag.ceil <= 2000 / 40 + 1 && flag.pace <= 2000 / 20 && O.thinkPlan(E.TIERS.extreme, 2000, 0).ceil === 0,
        "M3: a depth rung with 2 s left is bounded by the clock (" + JSON.stringify(flag) + ")");
      // v8-1-plan T1: a node rung's count is its calibrated search, in engine.js's own nodes per ms
      const nr = { nodes: 90000 };
      assert(O.NODES_PER_MS === E.NODES_PER_MS && O.thinkPlan(nr, 1800000, 0).search === 200 && O.thinkPlan(nr, 4000, 0).search < 200,
        "T1: a node rung searches its count on a long clock and fewer nodes short of time");
    }

    // resigning and offering a draw
    assert(!O.shouldResign([-1200, -1200, -1200]), "B4: no resignation in the first moves");
    const quiet = new Array(10).fill(30);
    assert(O.shouldResign(quiet.concat([-1100, -1500, -2000])), "B4: resigns after three moves at −10 or worse");
    assert(!O.shouldResign(quiet.concat([-1100, -300, -2000])), "B4: …sustained, not a single dip");
    assert(O.shouldResign(quiet.concat([-99990, -99992])), "B4: …or two moves into a mate against it");
    const level = new Array(12).fill(5);
    assert(O.shouldOfferDraw(level, 80, 12, null), "B4: offers a draw in a dead-level, quiet ending");
    assert(!O.shouldOfferDraw(level, 40, 12, null) && !O.shouldOfferDraw(level, 80, 2, null) && !O.shouldOfferDraw(level.concat([90]), 80, 12, null),
      "B4: …not in the opening, not while things still change, not when it is ahead");
    assert(!O.shouldOfferDraw(level, 80, 12, 70) && O.shouldOfferDraw(level, 100, 12, 70), "B4: …and not again straight after a decline");

    // your rating: Glicko-2 against the rungs, apart from the puzzle one
    {
      const stats = { v: 2, games: [] };
      const now = Date.UTC(2026, 8, 1);
      const recA = { id: "a", t: now, diff: "normal", result: "win" };
      const f1 = O.fileRating(stats, recA, now);
      assert(f1 && f1.before === null && f1.after.r > 1500 && stats.rating === f1.after, "B4: a first win moves a newcomer up, stored on the stats record");
      const rec = { id: "b", t: now + 1000, diff: "normal", result: "loss" };
      const f2 = O.fileRating(stats, rec, now + 1000);
      assert(f2.after.r < f1.after.r && rec.rb === Math.round(f1.after.r) && rec.ra === Math.round(f2.after.r) && Number.isFinite(rec.perf),
        "B4: each game carries rb / ra / perf (ra is what 「我的」 draws: progress-metrics.js ratingAfter)");
      const replay = O.rateHistory([recA, rec]);
      assert(Math.round(replay.r) === Math.round(f2.after.r), "B4: a profile from before B4 gets its rating by replaying its games");
      assert(recA.lad === O.LADDER && rec.lad === O.LADDER, "T1: a game filed now says which ladder it was rated against");
      // v8-1-plan T1: an 8.0 profile — records with no `lad`, on the twelve
      // 8.0 rungs — replays to the rating 8.0's own code gave it (computed on
      // 1972e19, before the ladder was re-stepped): the new ratings of the
      // same ids do not reach back into games played against the old ones
      {
        const ids80 = ["beginner", "casual", "learner", "improver", "steady", "solid", "easy", "easyplus", "normalminus", "normal", "hard", "extreme"];
        const res = ["win", "loss", "draw", "win", "loss"];
        const t0 = Date.UTC(2026, 5, 1);
        const old = [];
        for (let i = 0; i < 36; i++) old.push({ id: "g" + i, t: t0 + i * 86400000 * (i % 3 === 0 ? 3 : 1), diff: ids80[(i * 5) % 12], result: res[i % 5] });
        const r80 = O.rateHistory(old);
        assert(Math.abs(r80.r - 1228.7012797742468) < 1e-6 && Math.abs(r80.rd - 179.47270731277916) < 1e-6 &&
          Math.abs(r80.vol - 0.06009909724615745) < 1e-9 && r80.n === 36,
          "T1: an 8.0 profile's games replay to the same Glicko-2 rating as on 8.0 (" + (r80 && r80.r) + ")");
        assert(O.performance(old.slice(-10).map((g) => ({ level: g.diff, result: g.result }))) === 1309,
          "T1: …and the same performance rating over its last ten");
        assert(ids80.every((id) => O.opponentOf(id).r === O.RATING_80[id]) &&
          O.LEVELS.every((id) => O.opponentOf(id, O.LADDER).r === O.RATING[id]),
          "T1: an unmarked record is rated against 8.0's ladder, a marked one against today's");
        const replayed = O.rateHistory(old.concat([Object.assign({}, old[0], { id: "new", t: t0 + 400 * 86400000, lad: O.LADDER })]));
        assert(replayed.n === 37, "T1: old and new records replay together");
      }
      assert(O.ratingOfStats({ v: 2, games: [{ t: now, diff: "normal", result: "win" }] }).r > 1500, "B4: …when it has none stored");
      // (a game on today's ladder: an unmarked one is 8.0's, rated by 8.0's numbers)
      const s1700 = O.ratingOf("normal");
      assert(O.performance([{ level: "normal", result: "draw", lad: O.LADDER }]) === s1700, "B4: performance of a draw is the opponent's rating");
      assert(O.performance([{ level: "normal", result: "win", lad: O.LADDER }]) === s1700 + 400, "B4: …and a perfect score is capped at +400");
      assert(O.opponentOf("normal", 2).r === 1700 && O.opponentOf("normal", O.LADDER).r === O.ratingOf("normal"),
        "13.0: a game filed on ladder 2 (8.1 … 12.0) keeps that ladder's rating for its rung");
      assert(O.LADDER === 8 && O.opponentOf("beginner", 7).r === 654 && O.opponentOf("strongplus", 7).r === 2813 && O.opponentOf("beginner", 6).r === 694 && O.opponentOf("improver", 6).r === 945 && O.opponentOf("beginner", 8).r === O.ratingOf("beginner") && O.opponentOf("hard", 5).r === 2041 && O.opponentOf("hardplus", 5).r === 2128 && O.opponentOf("hard", 6).r === 2062,
        "37.0: ladder 8 is Maia-3's, a 32.0 … 36.0 game keeps ladder 7's 654 / 2813; and a 31.0 game keeps ladder 6's 694 / 945; 31.0 §5.2: hard / hardplus are Maia rungs on ladder 6; a game filed on ladder 5 (28.0 … 30.0) keeps 2041 / 2128");
      const five = (r, level) => new Array(5).fill({ level, result: r });
      assert(O.advice(five("win", "normal"), "normal", { r: 1800, rd: 60 }) === "up" &&
        O.advice(five("loss", "normal"), "normal", { r: 1500, rd: 60 }) === "down" &&
        O.advice(five("win", "normal"), "normal", { r: 1400, rd: 60 }) === null &&
        O.advice(five("win", "normal").slice(1), "normal", null) === null,
        "B4: move up after 70%+ over five, down after 25% or less — when the rating agrees");
      assert(O.neighbour("normal", "up").level === O.LEVELS[O.LEVELS.indexOf("normal") + 1], "B4: …to the persona one rung over");
      // Codex #89: five wins at one rung, each separated by two games at others,
      // still earn the move-up advice — the rung's own history, not the last ten overall
      {
        const other = O.LEVELS.find((l) => l !== "normal");
        const mix = { v: 2, games: [] };
        let t = now, last = null;
        for (let k = 0; k < 5; k++) {
          for (let j = 0; j < 2 && k > 0; j++) { const g = { id: "o" + k + j, t: ++t, diff: other, result: "draw" }; O.fileRating(mix, g, t); mix.games.push(g); }
          const g = { id: "n" + k, t: ++t, diff: "normal", result: "win" };
          mix.rating = { r: 1900, rd: 60, vol: 0.06, at: t, n: 20 };
          last = O.fileRating(mix, g, t);
          mix.games.push(g);
        }
        assert(last && last.advice === "up", "B4: five wins at a rung spread among other games still earn 「升一档」 (" + (last && last.advice) + ")");
      }
      // Codex #89: two games filed before the chunk landed are both in stats.games
      // when they are rated — each is rated from what came before it, in order
      {
        const g1 = { id: "q1", t: now, diff: "normal", result: "win" }, g2 = { id: "q2", t: now + 1000, diff: "normal", result: "loss" };
        const queued = { v: 2, games: [g1, g2] };
        O.fileRating(queued, g1, g1.t);
        O.fileRating(queued, g2, g2.t);
        const seq = { v: 2, games: [] };
        O.fileRating(seq, g1, g1.t); seq.games.push(g1);
        const g2b = Object.assign({}, g2);
        O.fileRating(seq, g2b, g2.t);
        assert(queued.rating.n === 2 && Math.round(queued.rating.r) === Math.round(seq.rating.r) && g1.ra > g2.ra,
          "B4: games rated late, in order, come out as if rated on time (n " + queued.rating.n + ")");
      }
      // #89 review: a game recorded unrated (its rung changed mid-game, or a
      // position set up by hand) moves nothing, filed or replayed
      {
        const st = { v: 2, games: [] };
        const file = (g) => { const f = O.fileRating(st, g, g.t); st.games.push(g); return f; };
        file({ id: "u1", t: now, diff: "normal", result: "win" });
        const kept = st.rating;
        const u = { id: "u2", t: now + 1000, diff: "extreme", result: "win", unrated: "changed" };
        const fu = file(u);
        file({ id: "u3", t: now + 2000, diff: "normal", result: "win" });
        const replay = O.rateHistory(st.games);
        assert(fu === null && u.ra === undefined && st.rating.n === 2 && kept.n === 1 && Math.round(replay.r) === Math.round(st.rating.r) && replay.n === 2,
          "B4: an unrated game is recorded but neither filed nor replayed into the rating (" + JSON.stringify({ fu: !!fu, n: st.rating.n, replay: replay.n }) + ")");
      }
    }

    // the app's hooks — few lines, each where the thing happens
    const mt = srcOf("maybeEngineTurn");
    assert(/OppUI\.plan\(engineSide\)/.test(mt), "B4: the engine's budget is opponents.js's clock plan");
    assert(/if \(OppUI\.resigns\(mv\)\) return;[\s\S]*gameMove\(/.test(mt), "B4: the engine resigns before it would play its move");
    assert(/OppUI\.maybeOffer\(\)/.test(mt), "B4: …and offers a draw after one");
    assert(/OppUI\.file\(s, rec/.test(srcOf("recordOutcome")) && /recordOutcome\(result, ""\)/.test(srcOf("recordGameIfOver")),
      "B4: every filed engine game goes through one door, which rates it");
    {
      const ui = fs.readFileSync(path.join(root, "src/web/js/opponents-ui.js"), "utf8");
      const paintBody = /function paint\(\) \{([\s\S]*?)\n  \}/.exec(ui);
      assert(paintBody && !/replaceChildren|innerHTML|appendChild|createElement/.test(paintBody[1]),
        "B4: the persona cards are relabelled in place, never rebuilt (7.6)");
      const html = fs.readFileSync(path.join(root, "src/web/index.html"), "utf8");
      assert(/id="draw-offer"[^>]*hidden[\s\S]{0,300}id="draw-accept"[\s\S]{0,200}id="draw-decline"/.test(html),
        "B4: the draw offer is static markup, shown and hidden, not built");
      for (const tc of ["15+10", "30", "custom"]) assert(html.includes('data-tc="' + tc + '"'), "B4: the clock row offers " + tc);
    }

    // the ratings are the measured ones
    const lad = JSON.parse(fs.readFileSync(path.join(root, "docs/measured.json"), "utf8")).ladder;
    assert(!!lad && lad.rating, "B4: docs/measured.json holds the ladder run");
    if (lad && lad.rating) {
      const off = O.LEVELS.filter((id) => O.RATING[id] !== lad.rating[id] || O.RATING_SE[id] !== lad.ratingSe[id]);
      assert(off.length === 0, "B4: opponents.js's ratings are docs/measured.json's" + (off.length ? " — " + off.join(",") : ""));
      assert(O.LEVELS.every((id, i) => i === 0 || O.RATING[id] > O.RATING[O.LEVELS[i - 1]]), "B4: the ladder is monotone");
      // 13.0 H: the scale is a least-squares line through every rung left as it
      // was (test-ladder.mjs fit --anchors=kept). 37.0 changed twenty of the
      // twenty-one at once, so it runs through the ladder before's own rungs,
      // which the new ones played (`ladderBefore`, --old)
      assert(!!lad.anchor && Array.isArray(lad.anchor.kept) && lad.anchor.kept.length >= 10 && lad.anchor.kept.every((id) => O.LEVELS.includes(id)),
        "B4: the scale is held by rungs whose ratings were on record (" + (lad.anchor && lad.anchor.kept ? lad.anchor.kept.length : 0) + ")");
      // the plan's acceptance (B4 for 新手 → 扎实, v8-1-plan T1 for the whole
      // ladder): every step one the stronger side scores 60–75% on, as fitted.
      // Each step's 95% interval is recorded beside it (`fitCi`, `h2hCi`) —
      // this holds the point estimate, which is what the games say; the
      // intervals say how sure (docs/v8-1-plan.md §9 M3).
      // 37.0: the last step is the exception. The rungs under it play as people
      // do; 全力 is Stockfish with no limit, and spacing the ladder up to it
      // evenly would have moved every rung above 高级 some 200 points
      const outside = lad.adjacent.filter((a) => !(a.fitPct >= 60 && (a.upper === "extreme" || a.fitPct <= 75)));
      assert(lad.adjacent.length === O.LEVELS.length - 1 && lad.adjacent.every((a, i) => a.lower === O.LEVELS[i] && a.upper === O.LEVELS[i + 1]) &&
        outside.length === 0 && lad.adjacent.every((a) => Array.isArray(a.fitCi) && a.fitCi[0] <= a.fitPct && a.fitPct <= a.fitCi[1]),
        "T1 / 37.0: every step up to 强力+ is 60–75% and 全力 is above it, each with its interval (" + outside.map((a) => a.upper + " " + a.fitPct + "%").join(", ") + ")");
      assert(Number.isFinite(lad.engineHours) && lad.played > 0 && lad.games === lad.played + lad.carried,
        "T1: the record says how many games were played for it, how many carried, and the engine time");
      const stale = O.LEVELS.filter((id) => JSON.stringify(lad.settings[id]) !== JSON.stringify(Object.assign({}, E.TIERS[id],
        { style: (O.PERSONAS.find((p) => p.level === id) || {}).style || "off" })));
      assert(stale.length === 0, "B4: the run measured the rungs that ship (re-run scripts/test-ladder.mjs)" + (stale.length ? " — " + stale.join(",") : ""));
    }
  }

  // 27.0 (review-26.0 §5.4): 跟着我的水平 — new games default to the rung
  // your rating is expected to score ~55% against, and after each rated game
  // it moves at most one rung by recommendation()'s thresholds; a persona
  // picked in the dialog turns it off, the entry beside the cards back on
  {
    loadModule(ctx, "src/web/js/opponents.js");
    loadModule(ctx, "src/web/js/opponents-ui.js");
    const O = ctx.Opponents;
    const E = (r, id) => 1 / (1 + Math.pow(10, (O.RATING[id] - r) / 400));
    const picks = [400, 800, 1000, 1300, 1500, 1900, 2400, 3200].map((r) => [r, O.autoLevel(r)]);
    assert(O.AUTO_EXPECT === 0.55 && picks.every(([r, id]) => O.LEVELS.every((x) => Math.abs(E(r, id) - 0.55) <= Math.abs(E(r, x) - 0.55))),
      "27.0: the matched rung is the one your rating is expected to score nearest 55% against (" + picks.map(([r, id]) => r + "→" + id).join(", ") + ")");
    assert(O.autoLevel(1300) === "easy" && O.autoLevel(1500) === "normalminus" && O.autoLevel(NaN) === null,
      "27.0: …1300 plays 本 (1285), 1500 plays 薇拉 (1467); no rating, no match");
    const g = (diff, result, extra) => Object.assign({ diff, result }, extra);
    const ww = [g("easy", "win"), g("easy", "win")];
    assert(O.autoStep(ww, "easy") === null && O.autoStep(ww.concat([g("easy", "loss")]), "easy") === "up" &&
      O.autoStep([g("easy", "win"), g("easy", "loss"), g("easy", "loss")], "easy") === null &&
      O.autoStep([g("easy", "loss"), g("easy", "loss"), g("easy", "loss")], "easy") === "down" &&
      O.autoStep([g("easy", "loss"), g("easy", "draw"), g("easy", "loss")], "easy") === null,
      "27.0: recommendation()'s thresholds — three games at least; all but one won: up; all lost: down; else stay");
    assert(O.autoStep([g("easy", "win"), g("easy", "win"), g("solid", "win"), g("easy", "win")], "easy") === null &&
      O.autoStep([g("easy", "win"), g("easy", "win"), g("easy", "win", { unrated: "setup" }), g("easy", "win")], "easy") === "up" &&
      O.autoStep(Array(9).fill(0).map((_, i) => g("easy", i < 4 ? "loss" : "win")), "easy") === "up",
      "27.0: …over the run at that rung since it was last changed to (unrated games skipped), the last six of it");
    assert(O.autoStep([g("extreme", "win"), g("extreme", "win"), g("extreme", "win")], "extreme") === null &&
      O.autoStep([g("beginner", "loss"), g("beginner", "loss"), g("beginner", "loss")], "beginner") === null,
      "27.0: …and nothing past either end of the ladder");

    // the UI's side, without a page: the dialog's draft and the filing
    const store = { session: { difficulty: "normal", personaId: "off" }, ui: { newGame: null } };
    let saved = 0, me = null, placed = null, isNew = false;
    loadModule(ctx, "src/web/js/level.js");
    const { seedOf, gameOf, levelText } = ctx;
    const lab = { "go.next": "接下来换成 {0}（{1}）" };
    const ui = ctx.createOpponentsUI({ doc: { getElementById: () => null }, store, t: (k) => k, tf: (k, v) => (lab[k] || k).replace(/\{(\d)\}/g, (_, i) => v[i]),
      tdot: (...a) => a.filter(Boolean).join(" · "), setText() {}, repaint() {}, saveSettings: () => { saved++; }, diffName: (x) => x,
      lang: () => "zh-CN", rating: () => me, placed: () => placed, seed: () => seedOf(placed, isNew), icon: () => null });
    const open = () => { store.ui.newGame = { mode: "ai", difficulty: store.session.difficulty, personaId: store.session.personaId }; ui.onOpen(); return store.ui.newGame; };
    let ng = open();
    assert(ng.auto === true && ng.difficulty === O.autoLevel(830),
      "27.0: a save from before 27.0 (no oppAuto) opens on 跟着我的水平; 32.0: with nothing said and nothing played, at level.js's start (" + ng.difficulty + ")");
    isNew = true; ng = open();
    assert(ng.difficulty === "beginner", "32.0: 没下过棋 opens on the first rung"); isNew = false;
    me = { r: 1300, rd: 60, vol: 0.06 };
    ng = open();
    assert(ng.auto === true && ng.difficulty === "easy", "27.0: …with a game rating, the first opening matches it once (1300 → 本)");
    placed = { r: 1100, soft: true }; me = null;
    ng = open();
    assert(ng.difficulty === O.autoLevel(800), "27.0: …before a first game, the placement less placeOpponent's 300 (" + ng.difficulty + ")");
    store.session.oppAuto = false; me = { r: 1300, rd: 60, vol: 0.06 };
    ng = open();
    assert(ng.auto === false && ng.difficulty === "normal", "27.0: a persona picked (oppAuto false) opens as it was, auto off");
    store.session.oppAuto = true;
    ng = open();
    assert(ng.auto === true && ng.difficulty === "normal", "27.0: …and 跟着我的水平 on opens on the rung it has stepped to, not re-matched each time");
    // 32.0 P1: the card names the next opponent, and 再来一盘 keeps to it. A
    // fresh save's oppAuto was undefined, and onOpen re-matched the level: the
    // card said 777 and the next game was against a 1477
    delete store.session.oppAuto; isNew = true; me = null; ng = open();
    store.session.difficulty = ng.difficulty; store.session.personaId = ng.personaId;
    {
      const won = ui.filed({ id: "n", level: "beginner", advice: null, after: { r: 760, rd: 170 } }, { games: [] }, g("beginner", "win", { id: "n" }));
      me = { r: 760, rd: 170, vol: 0.06 };
      const said = store.session.difficulty, ng2 = open();
      assert(store.session.oppAuto === true && ng2.difficulty === said && O.RATING[said] <= 760 + 400,
        "32.0: after a first win the next game's opponent is the one the card settled on (" + said + ", " + O.RATING[said] + (won.next ? ", " + won.next : "") + ")");
      // …and one far too strong is left at once, not a rung a game
      store.session.difficulty = "normal"; store.session.personaId = "off";
      ui.filed({ id: "m", level: "normal", advice: null, after: { r: 600, rd: 200 } }, { games: [] }, g("normal", "loss", { id: "m" }));
      assert(store.session.difficulty === O.autoLevel(600), "32.0: while provisional, a loss to someone far above goes straight to the matched rung (" + store.session.difficulty + ")");
      isNew = false; store.session.oppAuto = true;
    }
    // 32.0: one origin — the placement, the dialog and the first game's rating start from the same number
    assert(seedOf({ r: 1100 }, false).r === gameOf(1100) && seedOf({ r: 1100 }, false).rd < seedOf({ r: 1100, soft: true }, false).rd &&
      seedOf(null, true).r === 500 && seedOf(null, false).r === 830, "32.0: level.js: a placement, 会走子, 没下过棋 and nothing said each have one start, on the game's scale");
    {
      // 38.0: rated on the ladder, said on Lichess's scale (scale.js)
      loadModule(ctx, "src/web/js/scale.js");
      const { KNOTS, shown, ladderOf } = ctx, to50 = (x) => Math.round(x / 50) * 50;
      assert(levelText({ r: 1400, rd: 150 }, (k, v) => v.join("–")) === to50(shown(1250)) + "–" + to50(shown(1550)) && levelText({ r: 1402.3, rd: 60 }, () => "") === String(Math.round(shown(1402.3))),
        "32.0: a level is a range until it is settled, then a number (38.0: on Lichess's scale)");
      const rs = Array.from({ length: 300 }, (_, i) => 200 + i * 11);
      assert(rs.every((r, i) => !i || shown(r) >= shown(rs[i - 1])) && KNOTS.every(([a, b]) => Math.round(shown(a)) === b && Math.round(ladderOf(b)) === a) &&
        rs.filter((r) => r > KNOTS[0][0]).every((r) => Math.abs(ladderOf(shown(r)) - r) < 0.01),
        "38.0: the scale only ever rises, meets its knots, and leads back to where it came from");
      const said = O.LEVELS.map(O.shownOf);
      assert(said[0] === 400 && said.every((x, i) => !i || x > said[i - 1]), "38.0: the weakest opponent is said as 400, Lichess's floor, and each one after it as more (" + said.join(" ") + ")");
      const sc = JSON.parse(fs.readFileSync(path.join(root, "docs/measured.json"), "utf8")).scale;
      for (const [b, at] of [[700, sc.standing[700][0]], [900, sc.k0 + sc.k1 * 900], [2100, sc.k0 + sc.k1 * 2100]])
        assert(KNOTS.some(([a, l]) => l === b && Math.abs(a - at) <= 1), "38.0: scale.js's " + b + " is docs/measured.json's (" + Math.round(at) + ")");
      // The bar was every batch within 150; 1100 and 1300 each missed it once (+164, -212), and the owner
      // moved it to the average over the batches: one batch of a band is off by a hundred by chance alone.
      const off = Object.entries(sc.held).filter(([b]) => b <= 2100).map(([b, xs]) => [b, Math.round(xs.reduce((n, x) => n + x, 0) / xs.length), xs.length]);
      assert(off.length === 8 && off.every(([, x, n]) => n >= 4 && Math.abs(x) <= 150),
        "38.0: on people the scale was not made from, 700 to 2100, each band is within 150 on average (" + off.map(([b, x]) => b + ": " + x).join(", ") + ")");
    }
    // a filing: two wins and a loss at 本 → 尼可, saved, and the card says so
    store.session.difficulty = "easy"; store.session.personaId = "off"; saved = 0;
    const stats = { games: [g("easy", "win"), g("easy", "win")] };
    const rec = g("easy", "loss", { id: "x" });
    const f = ui.filed({ id: "x", level: "easy", advice: "down", after: { r: 1280 } }, stats, rec);
    assert(store.session.difficulty === "easyplus" && saved === 1 && f.next === "nico" && f.advice === null && stats.games.length === 2,
      "27.0: after a rated game, 跟着我的水平 moves one rung (本 → 尼可), saves it, and drops the 5-game advice");
    assert(ui.adviceLine(f, "easy") === "接下来换成 尼可（" + O.shownOf("easyplus") + "）", "27.0: …the end-of-game bar says it in one line (" + ui.adviceLine(f, "easy") + ")");
    const f2 = ui.filed({ id: "y", level: "easyplus", advice: null }, { games: stats.games.concat([rec]) }, g("easyplus", "win", { id: "y" }));
    assert(store.session.difficulty === "easyplus" && !f2.next, "27.0: …one game at the new rung moves nothing");
    store.session.oppAuto = false;
    const f3 = ui.filed({ id: "z", level: "easyplus", advice: "up" }, { games: [g("easyplus", "win"), g("easyplus", "win")] }, g("easyplus", "win", { id: "z" }));
    assert(store.session.difficulty === "easyplus" && f3.advice === "up" && !f3.next, "27.0: a persona picked: no step, the advice as before");
    const gc = fs.readFileSync(path.join(root, "src/web/js/game-controller.js"), "utf8");
    const app = fs.readFileSync(path.join(root, "src/web/js/app.js"), "utf8");
    assert(/if \(d\.auto != null\) store\.session\.oppAuto = d\.auto;/.test(gc) && /typeof s\.oppAuto === "boolean"/.test(app) && /oppAuto: store\.session\.oppAuto/.test(app),
      "27.0: 开始 commits the draft's mode; the setting is read and written with the others (additive: a save without it reads as on)");
    const html = fs.readFileSync(path.join(root, "src/web/index.html"), "utf8");
    assert(/id="row-opponent"[\s\S]*?id="op-auto"[^>]*aria-pressed="false"[^>]*data-i18n="ng\.auto"[\s\S]*?<\/div>\s*<div class="setting-row stack" id="row-color"/.test(html),
      "27.0: 跟着我的水平 is one more item in the dialog's opponent row, not a button elsewhere");
  }

  // 25.0 N13 (对手用时像人): unclocked, a rung's minMs is a mean, not a
  // constant — quicker for an only move, a check to answer, a recapture or
  // the opening, slower where there is a lot to look at, and the same FEN
  // always held the same time (think-time.js; a clock keeps thinkPlan's pace)
  {
    loadModule(ctx, "src/web/js/think-time.js");
    loadModule(ctx, "src/web/js/classics.js");
    const E = ctx.ChessEngine, ms = ctx.thinkMs, fac = ctx.thinkFactor;
    const rungs = ["beginner", "normalminus", "normal"].map((id) => [id, E.TIERS[id].minMs]);
    const forced = "k7/8/8/8/8/8/1r6/K7 w - - 0 1";
    const busy = "r1bq1rk1/ppp2ppp/2np1n2/2b1p3/2B1P3/2NP1N2/PPP2PPP/R1BQ1RK1 w - - 0 7";
    const check = "rnbqkbnr/ppp2ppp/3p4/1B2p3/4P3/8/PPPP1PPP/RNBQK1NR b KQkq - 1 3";
    assert(new Chess(forced).moves().length === 1 && new Chess(busy).moves().length > 30 && new Chess(check).in_check(),
      "N13: the forced position has one move, the busy one many, and the third is a check");
    assert(rungs.every(([, m]) => ms(m, forced, "b2", Chess) < ms(m, busy, "e3", Chess) * 0.6 && ms(m, check, "c6", Chess) < ms(m, busy, "e3", Chess)),
      "N13: an only move and a check to answer come quicker than a busy middlegame, on every rung (" +
      rungs.map(([id, m]) => id + " " + ms(m, forced, "b2", Chess) + "/" + ms(m, check, "c6", Chess) + "/" + ms(m, busy, "e3", Chess)).join(", ") + " ms)");
    // a recapture: 1.e4 d5 2.exd5, and the queen takes back on d5
    {
      const g = new Chess(), fens = [g.fen()];
      for (const m of ["e4", "d5", "exd5"]) { g.move(m); fens.push(g.fen()); }
      const now = g.fen();
      assert(fac(now, "d5", Chess, fens) < 0.7 && fac(now, "d5", Chess, fens.slice(-2)) < 0.7 && fac(now, "d5", Chess, ["8/8/8/8/8/8/8/8 w - - 0 1", now]) > 0.7,
        "N13: a recapture is quick (and a capture on a square nothing was just taken on is not one)");
    }
    // the mean over a fixed sample (every position of the ten classics) stays within ±15% of the old fixed minimum
    const sample = [];
    for (const c of ctx.CHESS_CLASSICS) {
      const g = new Chess(); g.load_pgn(c.pgn, { sloppy: true });
      const r = new Chess(), fens = [r.fen()];
      for (const m of g.history({ verbose: true })) { sample.push([r.fen(), m.to, fens.slice()]); r.move(m); fens.push(r.fen()); }
    }
    for (const [id, m] of rungs) {
      const xs = sample.map(([f, to, h]) => ms(m, f, to, Chess, h));
      const mean = xs.reduce((a, b) => a + b, 0) / xs.length;
      assert(sample.length > 400 && Math.abs(mean - m) <= 0.15 * m && Math.min(...xs) >= Math.floor(0.35 * m) && Math.max(...xs) <= Math.ceil(1.7 * m),
        "N13: " + id + " holds " + Math.round(mean) + " ms on average over " + sample.length + " positions (minMs " + m + ", ±15%), " + Math.min(...xs) + "–" + Math.max(...xs) + " ms");
    }
    const same = sample.slice(0, 60).every(([f, to, h]) => ms(600, f, to, Chess, h) === ms(600, f, to, Chess, h.slice()));
    const tt = fs.readFileSync(path.join(root, "src/web/js/think-time.js"), "utf8");
    assert(same && !/Math\.random/.test(tt), "N13: the same FEN is held the same time (a position hash, not Math.random)");
    assert(ms(600, "not a fen", "e4", Chess) === 600, "N13: a position it cannot read holds the rung's minimum");
    // 27.0 (review-26.0 §5.4): the quick replies are named apart — an only move,
    // a check answered, a recapture — at exactly the hold thinkMs gives them, so
    // engine.js can cut Stockfish's read to it (test-engine.mjs holds the cut);
    // a busy position and the opening by heart are not quick, nor is a capture
    // on a square nothing was just taken on
    {
      const q = ctx.quickMs;
      const g = new Chess(), fens = [g.fen()];
      for (const m of ["e4", "d5", "exd5"]) { g.move(m); fens.push(g.fen()); }
      const back = g.fen();
      const opening = new Chess().fen();
      const quickOnes = [[forced, "b2", undefined], [check, "c6", undefined], [back, "d5", fens]];
      assert(rungs.every(([, m]) => quickOnes.every(([f, to, h]) => q(m, f, to, Chess, h) > 0 && q(m, f, to, Chess, h) === ms(m, f, to, Chess, h))),
        "27.0: an only move, a check answered and a recapture are quick replies, held what thinkMs holds them (" +
        quickOnes.map(([f, to, h]) => q(350, f, to, Chess, h)).join("/") + " ms on 皮普)");
      assert(rungs.every(([, m]) => q(m, busy, "e3", Chess) === 0 && q(m, opening, "e4", Chess, [opening]) === 0 &&
        q(m, back, "d5", Chess, ["8/8/8/8/8/8/8/8 w - - 0 1", back]) === 0 && q(m, "not a fen", "e4", Chess) === 0),
        "27.0: …a busy middlegame, the opening by heart, a capture that is not a recapture and an unreadable position are not");
      const quickAll = sample.filter(([f, to, h]) => q(350, f, to, Chess, h) > 0);
      assert(quickAll.length > 20 && quickAll.every(([f, to, h]) => q(350, f, to, Chess, h) <= 0.6 * 1.15 * 350 + 1),
        "27.0: over the classics, every quick reply is held at most 0.69× the rung's minimum (" + quickAll.length + " of " + sample.length + ")");
    }
    const eng = fs.readFileSync(path.join(root, "src/web/js/engine.js"), "utf8");
    const chunk = fs.readFileSync(path.join(root, "src/web/js/opponents-chunk.js"), "utf8");
    // 25.4: a clocked game's pace is a mean too, held under thinkPlan's `most`
    assert(/const mean = pace != null \? pace : base\.minMs;/.test(eng) && /P\.thinkMs\(mean,/.test(eng) &&
      /if \(plan\) hold = Math\.min\(hold, plan\.most/.test(eng) && !/^import .*think-time/m.test(eng) && /thinkMs,\s+\/\/[^\n]*\n\s+quick: \(ms, fen, uci, p\) => \(uci \? quickMs\(/.test(chunk),
      "N13 / 25.4: a clocked game's pace breathes too, never past thinkPlan's `most`; the module comes with the opponents chunk, not the bundle");
  }

  // 30.0: each style opens like itself — a bonus on the first full move only,
  // among the moves the net already rates as human (pick.js)
  {
    const C = Chess, Pr = ctx.ChessPersona;
    const sc = (id, fen, san) => { const b = new C(fen), a = new C(fen); return Pr.score(id, a.move(san), a, b); };
    const S0 = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
    const E4 = "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq e3 0 1";
    const D4 = "rnbqkbnr/pppppppp/8/8/3P4/8/PPP1PPPP/RNBQKBNR b KQkq d3 0 1";
    assert(sc("attacker", S0, "e4") > sc("attacker", S0, "d4") && sc("attacker", E4, "c5") > sc("attacker", E4, "e5"),
      "30.0 openings: the attacker opens 1.e4 and answers it with the Sicilian");
    assert(sc("solid", S0, "d4") > sc("solid", S0, "e4") && sc("solid", E4, "c6") > sc("solid", E4, "c5") && sc("solid", D4, "d5") > sc("solid", D4, "g6"),
      "30.0 openings: the solid player opens 1.d4, meets 1.e4 with the Caro-Kann, 1.d4 with …d5");
    assert(sc("principled", E4, "e5") > sc("principled", E4, "c5") && sc("principled", D4, "d5") > sc("principled", D4, "g6"),
      "30.0 openings: the principled player answers in kind — 1…e5, 1…d5");
  }
  // 31.0 §5.3: the personas' openings — every line legal, plies 2–8 only,
  // the lines still matching, and nothing for a persona without a style
  {
    loadModule(ctx, "src/web/js/persona-book-chunk.js");
    loadModule(ctx, "src/web/js/persona-book.js");
    const B = ctx.CHESS_PERSONA_BOOK, move = ctx.bookMove;
    const bad = [];
    for (const [style, lines] of Object.entries(B)) {
      if (!ctx.ChessPersona.SLACK[style]) bad.push("style " + style);
      for (const l of lines) { const g = new Chess(); const m = l.split(" "); if (m.length !== 8 || !m.every((x) => g.move(x))) bad.push(style + ": " + l); }
    }
    assert(!bad.length && Object.keys(B).length >= 3, "31.0 §5.3 人格开局：每条线 8 个半着、都合法，风格都在 SLACK 里", bad.join(" / "));
    const one = () => 0;
    assert(move(B, "attacker", [], one) === null && move(B, "attacker", ["e4"], one) != null && move(B, "attacker", "e4 e5 f4 exf4 Nf3 g5 h4 g4".split(" "), one) === null,
      "31.0 §5.3 只管第 2–8 个半着：第 1 手和第 9 手起都是这一档自己的");
    assert(move(B, "attacker", "e4 e5 f4".split(" "), one) === "exf4" && move(B, "solid", ["e4"], one) != null && move(B, "solid", ["h4"], one) === null,
      "31.0 §5.3 跟着棋局走：还在线里就按线走，出了线就交还给引擎");
    const firsts = new Set(Array.from({ length: 40 }, (_, k) => move(B, "attacker", ["e4"], () => k / 40)));
    assert(firsts.size >= 2 && move(B, "off", ["e4"], one) === null && ctx.createPersonaBook().pick("off", ["e4"]) === null,
      "31.0 §5.3 在匹配的几条线里随机选一条；没有风格的对手没有开局书", [...firsts].join(","));
    const turn = fs.readFileSync(path.join(root, "src/web/js/turn.js"), "utf8");
    assert(/fens\[0\] === START_FEN \? PBook\.pick\(store\.session\.personaId/.test(turn) && /!store\.game\.imported/.test(turn),
      "31.0 §5.3 只在从初始局面开始的人机对局里用（摆的局面、导入的棋谱不用）");
  }
}
