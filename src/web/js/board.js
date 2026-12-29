/**
 * Chess board canvas renderer + hit testing. Pure view: reads a model
 * function on every draw, never touches game rules.
 * Model: { position, flipped, selected, legalTargets, lastMove, checkSquare,
 *          hintMove, stars }
 *   position: chess.js .board() — [8][8] of {type,color}|null, row 0 = rank 8
 *   selected/checkSquare: square names ("e2") | null
 *   mated: true when checkSquare is a mated king, not merely a checked one
 *   legalTargets: array of square names
 *   lastMove/hintMove: {from,to} | null (hintMove renders as an arrow)
 *   stars: array of square names — lesson goal markers (gold stars)
 *   flashSquare: square name | null — brief success flash (lesson feedback)
 *   cursor: square name | null — keyboard focus ring (keyboard play)
 *   shapes: {arrows: [{from,to,color}], circles: [{sq,color}]} | undefined —
 *     the player's own annotations on this position, colour letters G/R/B/Y
 *     (lichess's), painted from the --shape-* tokens (v6-plan Q2.4)
 *   success: true while the position is a solved puzzle or lesson — no
 *     check glow then: the red says danger, never "right" (v8-0-plan A5)
 *   mark: {sq, ok} | null — a puzzle move's ✓ or ✗ on its square's corner
 *   result: [{sq, kind: "win"|"loss"|"mate"|"draw"}] | null — the ending, on
 *     the kings' squares (v8-0-plan A5)
 * @module board
 */
import { loadChunk } from "./chunk.js";
import { PIECE_CHUNKS } from "./lazy-content.js";
import { easeFromCss } from "./motion.js";
  const FILES = "abcdefgh";

  // Solid glyph set for both colors — colored via fill, outlined for contrast.
  const GLYPHS = { k: "♚", q: "♛", r: "♜", b: "♝", n: "♞", p: "♟" };

  /**
   * Board colours, read from the stylesheet so the board belongs to the theme.
   *
   * Until 1.11 these were six constants baked into this file, which meant the
   * four themes changed the frame, the panel and the coordinate ink and left
   * the 64 squares identical — measured: every theme painted 240,217,181 and
   * 181,136,99. "Night" was a dark green frame around a bright tan board. The
   * squares are what a player looks at essentially the whole time, so a theme
   * that cannot touch them is a theme in name only.
   *
   * The fallbacks are the old constants: if a theme forgets a variable the
   * board still draws, in the colours it always had.
   */
  const PAINT = {
    light: ["--sq-light", "#f0d9b5"],
    dark: ["--sq-dark", "#b58863"],
    sel: ["--sq-sel", "rgba(0, 150, 0, 0.52)"],
    last: ["--sq-last", "rgba(0, 255, 0, 0.28)"],
    check: ["--sq-check", "rgba(245, 70, 55, 0.52)"],
    dot: ["--sq-dot", "rgba(30, 30, 30, 0.28)"],
    ring: ["--sq-ring", "rgba(30, 30, 30, 0.32)"],
    // 1.12 moved the squares onto variables and stopped there, so these four
    // kept the wood theme's values on every board. They are marks *on* the
    // squares, and a theme that repaints the squares under them but not them
    // is the same half-done job the squares were.
    hint: ["--sq-hint", "rgba(24, 84, 92, 0.76)"],
    star: ["--sq-star", "rgba(230, 170, 30, 0.95)"],
    starEdge: ["--sq-star-edge", "rgba(120, 80, 0, 0.5)"],
    flash: ["--sq-flash", "rgba(72, 190, 100, 0.45)"],
    // the keyboard cursor is a double stroke because it has to stay legible on
    // both square colours *and* on top of a black or a white piece
    cursor: ["--sq-cursor", "rgba(255, 255, 255, 0.95)"],
    // the contact shadow under a standing piece: a light board wants a
    // different one from a dark board, so it belongs to the palette too
    pieceShadow: ["--piece-shadow", "rgba(38, 20, 4, 0.13)"],
    cursorEdge: ["--sq-cursor-edge", "rgba(20, 20, 20, 0.55)"],
    // the four annotation colours, lichess's letters: a theme tunes them
    // like every other mark, and the fallbacks are lichess's own values
    shapeG: ["--shape-g", "rgba(21, 120, 27, 0.8)"],
    shapeR: ["--shape-r", "rgba(136, 32, 32, 0.8)"],
    shapeB: ["--shape-b", "rgba(0, 48, 136, 0.8)"],
    shapeY: ["--shape-y", "rgba(232, 143, 0, 0.8)"],
    // 7.8 §2: the engine lines as arrows — line 1 in the hint's colour, the
    // other two the same hue a step lighter; letters E and e below
    engine: ["--engine-arrow", "rgba(24, 84, 92, 0.76)"],
    engineAlt: ["--engine-arrow-alt", "rgba(24, 84, 92, 0.4)"],
    // 7.7 §5: the analysis marks' badge, on the one scale the move list, the
    // report and the curve already read (--judge-*), and the two side inks
    // for the glyph inside it — whichever reads on that fill
    judgeSoft: ["--judge-soft", "#c9b458"],
    judgeMid: ["--judge-mid", "#e0a03c"],
    judgeBad: ["--judge-bad", "#e05252"],
    // v8-0-plan A4/A5: the one colour for "right" on the board — the !! and
    // ! of a graded review, a solved puzzle's ✓. Never the check's red.
    judgeGood: ["--judge-good", "#4caf6a"],
    // a drawn game's badge: neither side's colour, the interface's quiet ink
    judgeDraw: ["--muted", "#8f8a84"],
    sideWhite: ["--side-white", "#f2f2ee"],
    sideBlack: ["--side-black", "#1d1d1b"],
  };
  const JUDGE_PAINT = { "?!": "judgeSoft", "?": "judgeMid", "??": "judgeBad", "!!": "judgeGood", "!": "judgeGood" };
  const SHAPE_PAINT = { G: "shapeG", R: "shapeR", B: "shapeB", Y: "shapeY", E: "engine", e: "engineAlt" };
  /** resolved once per theme change, not once per square */
  let _paint = null;
  function paint() {
    if (_paint) return _paint;
    const out = {};
    let cs = null;
    try { cs = getComputedStyle(document.documentElement); } catch (_) { cs = null; }
    for (const key of Object.keys(PAINT)) {
      const [varName, fallback] = PAINT[key];
      const v = cs ? cs.getPropertyValue(varName).trim() : "";
      out[key] = v || fallback;
    }
    // the interface's own type for the one piece of text the board draws
    let ff = "";
    try { ff = document.body ? getComputedStyle(document.body).fontFamily : ""; } catch (_) { ff = ""; }
    out.font = ff || "sans-serif";
    _paint = out;
    return out;
  }
  /**
   * call when the theme changes — the next draw re-reads the variables. The
   * sprites go too — they were printed in the paper board's ink (v8-0-plan
   * A3); 19.0 S8 removed that board, and clearing them on a switch stays.
   */
  function invalidatePaint() { _paint = null; _slideMs = null; _durs = {}; _ease = null; _sprites = {}; }

  /**
   * How long a piece takes to slide, read from the same --dur-base the panel
   * and the buttons use. It was 150 written here, a fourth number in a fourth
   * place while the stylesheet ran seven of its own.
   *
   * @returns {number} milliseconds
   */
  let _slideMs = null;
  function slideMs() {
    if (_slideMs !== null) return _slideMs;
    let v = "";
    try { v = getComputedStyle(document.documentElement).getPropertyValue("--dur-base").trim(); }
    catch (_) { v = ""; }
    const m = /^(\.?\d*\.?\d+)(m?s)$/.exec(v);
    _slideMs = m ? Number(m[1]) * (m[2] === "s" ? 1000 : 1) : 200;
    return _slideMs;
  }

  /** The other two durations (--dur-quick, --dur-slow), read the same way. */
  let _durs = {};
  function durMs(name) {
    if (_durs[name] != null) return _durs[name];
    let v = "";
    try { v = getComputedStyle(document.documentElement).getPropertyValue(name).trim(); }
    catch (_) { v = ""; }
    const m = /^(\.?\d*\.?\d+)(m?s)$/.exec(v);
    _durs[name] = m ? Number(m[1]) * (m[2] === "s" ? 1000 : 1) : 200;
    return _durs[name];
  }

  /**
   * v8-0-plan A5: every canvas motion on the stylesheet's own curve, --ease,
   * through motion.js's lookup table. It was a quadratic easeOut written
   * here, a second curve beside the one test-chess allows the CSS: a piece's
   * slide and the panel's slide next to it started and settled differently.
   */
  let _ease = null;
  function ease(t) {
    if (!_ease) {
      let v = "";
      try { v = getComputedStyle(document.documentElement).getPropertyValue("--ease"); } catch (_) { v = ""; }
      _ease = easeFromCss(v);
    }
    return _ease(t);
  }

  /**
   * The same colour at zero alpha — the far stop of the check gradient, which
   * has to fade the theme's own red out rather than the one red that used to
   * be written here.
   *
   * @param {string} col a CSS colour as authored in the theme variables
   * @param {number} [alpha] the alpha to give it (default 0: transparent)
   * @returns {string} the same hue at that alpha
   */
  function fade(col, alpha) {
    const a = alpha == null ? 0 : alpha;
    const m = /rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)/.exec(col);
    if (m) return "rgba(" + m[1] + "," + m[2] + "," + m[3] + "," + a + ")";
    const h = /^#([0-9a-f]{6})$/i.exec(col.trim());
    if (h) {
      const n = parseInt(h[1], 16);
      return "rgba(" + (n >> 16 & 255) + "," + (n >> 8 & 255) + "," + (n & 255) + "," + a + ")";
    }
    return "rgba(0,0,0," + a + ")";
  }

  /** Relative luminance of a #rrggbb / rgb() colour, 0..1 (WCAG). */
  function luminance(col) {
    let r = 0, g = 0, b = 0;
    const m = /rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)/.exec(col);
    const h = /^#([0-9a-f]{6})$/i.exec(col.trim());
    if (m) { r = +m[1]; g = +m[2]; b = +m[3]; }
    else if (h) { const n = parseInt(h[1], 16); r = n >> 16 & 255; g = n >> 8 & 255; b = n & 255; }
    const lin = (c) => { c /= 255; return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); };
    return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
  }

  /** 5-point star path centered at (cx,cy) with outer radius r. */
  function starPath(ctx, cx, cy, r) {
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const ang = -Math.PI / 2 + (i * Math.PI) / 5;
      const rad = i % 2 === 0 ? r : r * 0.42;
      const x = cx + Math.cos(ang) * rad;
      const y = cy + Math.sin(ang) * rad;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
  }

  let _canvas = null;
  let _model = null;
  // v8-2-plan F3: until the shell shows its first view, and while a page
  // lies over the stage, draw() is skipped; uncovering draws. A launch onto
  // the library drew the board ten times under the page, each frame with it
  // a raster of the whole canvas (0.35–0.85 s in Chromium without a GPU,
  // before paintContactShadow's stamp), the library's reads waiting behind.
  let _shown = false;
  function cover(on) { if ((_shown = !on)) draw(); }
  /** live drag ghost: {from, x, y} in canvas pixels | null */
  // The drag lives in the model, not in a variable here — see draw(). It used
  // to be pushed in through setDrag(), which made the board hold a second copy
  // of something the app already knew: `store.ui.dragging`. Two copies of one
  // fact is one more than a renderer needs.
  /** how much a piece grows while it is being held */
  const LIFT = 1.12;
  /** live rebound of a refused drop: {piece, to, x, y, start, dur} | null */
  let _rebound = null;
  /** live slide animation: {from, to, start, dur} | null */
  let _anim = null;

  // --- SVG piece sprites (pieces.js). Vector art decoded once per square
  // size into offscreen canvases; the Unicode-glyph path below stays as a
  // fallback for the frames before the images finish decoding.
  const _imgs = {};
  let _sprites = {};
  let _spriteSize = 0;

  /**
   * The piece sets, by id (v7-7-plan §6). Each is licence-cleared in its own
   * module's header; the About panel lists them.
   *
   * v8-0-plan F5: Merida is a chunk (js/chunk-merida.js), not part of the
   * bundle — most players never leave the standard set, and 34 KB of SVG text
   * was parsed before every first paint for them. It is read off the window
   * when wanted; chunk-boot.js has already put it there when the saved
   * settings name it, so a Merida player's first frame is still Merida.
   *
   * v8-0-plan A3: seven sets. `cburnett` is Colin Burnett's original
   * drawing (pieces-cburnett.js); the heavier 7.x redrawing it replaced stays
   * as `classic` (pieces.js). 16.0 V: Merida is the default; 17.0 F: every
   * set is a chunk (PIECE_CHUNKS) — classic too, once the move list's
   * figurines came from figurines.js — read off the window the same way Merida
   * always was, and fetched before the first frame by chunk-boot.js.
   */
  const PIECE_SETS = {};
  for (const id of Object.keys(PIECE_CHUNKS)) PIECE_SETS[id] = () => globalThis[PIECE_CHUNKS[id].global] || null;
  let _set = "merida"; // 16.0 V: look.js LOOK_DEFAULT; settings replace it before the first draw
  /** the set whose twelve images are decoding right now, or null */
  let _pending = null;
  /**
   * How many times a finished decode repainted the board — read by
   * test-board-e2e through window.__chess (v8-0-plan F5: once per set, not
   * once per piece).
   */
  let _imageRedraws = 0;

  /**
   * v11-0-plan V2 (b): Colin Burnett's drawing, kept, with a finer pen. Its
   * 1.5-unit outline was cut for 45px squares; on a 100px square it is a 3px
   * black rule round every man, and the board read heavy. 1.2 keeps every
   * line of the drawing and its legibility on both square colours. Only the
   * default set: the others were drawn with their own weights.
   */
  function refined(set, svg, px) {
    if (set !== "cburnett") return svg;
    // 12.0 S: …and at a small size, a heavier one. The 1.2 pen is 1.1 px on
    // a 40 px square and 0.4 px on the 14 px squares of a card's board, where
    // a white man's outline faded into the light square. Below ~37 px the
    // pen is held at about one CSS pixel (45 units / the square), to 2.6.
    const w = px > 0 ? Math.min(2.6, Math.max(1.2, 45 / px)) : 1.2;
    return svg.replace(/stroke-width="1\.5"/g, 'stroke-width="' + w.toFixed(2).replace(/\.?0+$/, "") + '"');
  }

  function initPieceImages() {
    const svgs = PIECE_SETS[_set]();
    if (!svgs || typeof Image === "undefined") return;
    const want = _set;
    if (_pending === want) return;
    _pending = want;
    // Every load — the first one and a switch alike — decodes all twelve and
    // then swaps them in at once and draws once. A switch always worked this
    // way (piece by piece showed a board of two sets); the first load did not:
    // each onload threw the sprite cache away and repainted the whole board,
    // twelve repaints of ~150 ms each in headless Chromium, all of them before
    // DOMContentLoaded (v8-0-plan F5). Until the swap the glyph fallback in
    // draw() stands in, exactly as it did for the first frame before.
    const fresh = {};
    const waits = Object.keys(svgs).map((key) => {
      const img = new Image();
      fresh[key] = img;
      const loaded = new Promise((res) => { img.onload = res; img.onerror = res; });
      img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(refined(want, svgs[key]));
      // decode() rejects on an undecodable image; the glyph fallback then
      // covers that one piece (spriteFor checks naturalWidth)
      return img.decode ? img.decode().catch(() => loaded) : loaded;
    });
    Promise.all(waits).then(() => {
      // no longer decoding, whether or not it is still wanted: left marked,
      // a switch back to this set would find it "in flight" and return, and
      // nothing would ever install it (Codex on #85)
      if (_pending === want) _pending = null;
      if (_set !== want) return; // superseded by a later switch
      Object.assign(_imgs, fresh);
      _sprites = {};
      _imageRedraws++;
      draw();
    });
  }

  /** Choose the piece set by id; an unknown id is ignored. */
  function setPieceSet(id) {
    if (!PIECE_SETS[id] || id === _set) return;
    _set = id;
    // not attached yet: attach() starts the load for whatever is chosen then
    if (_canvas) loadSet();
  }
  /** Decode the chosen set, fetching its chunk first if it is not here. */
  function loadSet() {
    if (PIECE_SETS[_set]()) { initPieceImages(); return; }
    const id = _set;
    setSvgs(id)
      .then(() => { if (_set === id) initPieceImages(); })
      .catch(() => { /* the current set keeps drawing */ });
  }
  /**
   * The twelve SVGs of set `id`, fetching its chunk if need be — for the
   * board, and for the piece picker's previews (appearance-ui.js), which
   * show a set before it is chosen. Rejects for an unknown id.
   * @returns {Promise<object>}
   */
  function setSvgs(id) {
    if (!PIECE_SETS[id]) return Promise.reject(new Error("no piece set " + id));
    const have = PIECE_SETS[id]();
    if (have) return Promise.resolve(have);
    return loadChunk(PIECE_CHUNKS[id].file, PIECE_CHUNKS[id].global);
  }

  /** Counters for the tests (v8-0-plan F5). */
  /** the hint arrow the last frame drew ("b3b8"), for the tests — nothing else can see a canvas arrow */
  let _lastHint = null;
  function stats() { return { imageRedraws: _imageRedraws, hint: _lastHint }; }

  /**
   * Offscreen raster of piece `key` at `size` device pixels, or null while the
   * SVGs are still decoding.
   *
   * Two sizes are cached, not one: the board size, and that size × LIFT. A
   * dragged piece is drawn 12% larger, and with a single cache that meant
   * scaling a bitmap up — so the one piece the player is looking at, held
   * under the pointer, was the only blurry thing on the board. 缺陷 18.
   *
   * design-constraints §2 says "只缓存一个尺寸 round(step)", because changing
   * size re-rasterises twelve pieces. That reasoning is about *board* sizes,
   * which change as the window does; these two are a fixed pair and the second
   * is only ever built while something is actually being dragged.
   */
  function spriteFor(key, size) {
    const img = _imgs[key];
    if (!img || !img.complete || !img.naturalWidth) return null;
    if (size !== _spriteSize && size !== Math.round(_spriteSize * LIFT)) {
      _sprites = {}; _spriteSize = size;
    }
    const ck = key + "@" + size;
    let c = _sprites[ck];
    if (!c) {
      c = document.createElement("canvas");
      c.width = size;
      c.height = size;
      const g = c.getContext("2d");
      // v11-0-plan V2 (b): a breath of relief — a soft shade under the
      // man's own outline, so it stands off the square rather than being
      // printed on it (the contact shadow is the ground; this is the body).
      // 19.0 S8: the paper board's ink reprint (board-skin.js) went with it.
      if (_set === "cburnett") {
        g.shadowColor = "rgba(0, 0, 0, 0.22)";
        g.shadowBlur = size * 0.03;
        g.shadowOffsetY = size * 0.015;
      }
      g.drawImage(img, 0, 0, size, size);
      _sprites[ck] = c;
    }
    return c;
  }

  /**
   * 7.8 §1c: the current set's picture of piece `key`, for the DOM — the
   * in-board promotion picker draws with the same art as the board, not the
   * Unicode glyphs it used to. A data: URL of the SVG the sprites decode.
   */
  // 15.0 P: one URL per set, man and size — the Today page's four small
  // boards asked for 128 of them at launch, each a fresh encode of the SVG,
  // for 12 distinct men
  const _srcs = new Map();
  function pieceSrc(key, px) {
    const k = _set + "|" + key + "|" + px;
    let src = _srcs.get(k);
    if (src == null) {
      const svgs = PIECE_SETS[_set]();
      src = svgs && svgs[key] ? "data:image/svg+xml;charset=utf-8," + encodeURIComponent(refined(_set, svgs[key], px)) : "";
      // a set still loading answers "" — not kept, so it is asked again once it is in
      if (src) _srcs.set(k, src);
    }
    return src;
  }

  /** Where `sq` is drawn right now: screen column and row, 0–7 from top left. */
  function screenCell(sq) {
    const m = _model ? _model() : null;
    const p = screenPos(sq, !!(m && m.flipped));
    return { col: p.sc, row: p.sr };
  }

  function attach(canvas, modelFn) {
    _canvas = canvas;
    _model = modelFn;
    if (!Object.keys(_imgs).length) loadSet();
  }

  /**
   * The mark scale: two radii, three stroke weights.
   *
   * Ten marks used to carry ten geometries — three ring radii (.44 / .45 /
   * .46) and seven stroke weights (.015 .02 .035 .045 .055 .06 .075). The
   * visible cost: the drag ring (.46 / .06) sat on the legal-target ring
   * (.44 / .075) as two almost-concentric circles of different thickness,
   * which reads as a rendering fault rather than as two marks. 缺陷 16.
   *
   * Every mark now picks a step instead of inventing one. Fractions of the
   * square, so they hold at any board size.
   */
  const MARK = {
    /** a ring drawn around a square — one radius, whatever it means */
    ring: 0.45,
    /** the dot inside a legal-target ring on an occupied square */
    dot: 0.14,
    /** hairline: an outline whose job is contrast, not weight */
    hair: 0.02,
    /** the ordinary mark weight */
    line: 0.045,
    /** the one the eye should go to first */
    bold: 0.075,
    /** the hint arrow's shaft — a body, not a stroke round something else */
    arrow: 0.13,
  };

  /** Slide the piece now sitting on `to` in from→to over ~150ms (live moves). */
  /**
   * The OS "reduce motion" setting, watched live.
   *
   * v1.10 honoured it in CSS and stopped there, which missed the motion people
   * actually see: a piece gliding across the board happens dozens of times a
   * game, a panel slide once. That glide is canvas + requestAnimationFrame, so
   * no media query in the stylesheet can reach it — the check has to be here.
   *
   * Watched rather than read once: someone who turns the setting on mid-session
   * because the motion is making them ill should not have to restart the app.
   */
  let _reduceMotion = false;
  (function watchReducedMotion() {
    try {
      if (typeof window === "undefined" || !window.matchMedia) return;
      const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
      _reduceMotion = !!mq.matches;
      const onChange = (ev) => { _reduceMotion = !!ev.matches; };
      if (mq.addEventListener) mq.addEventListener("change", onChange);
      else if (mq.addListener) mq.addListener(onChange); // Safari < 14
    } catch (_) { /* no matchMedia: animate, as before */ }
  })();

  /**
   * Slide one or more pieces to their new squares.
   *
   * Castling is the reason this takes a list. It is the only move that shifts
   * two men at once, and it is the move beginners find hardest to read (lesson
   * 20 exists for it) — animating the king while the rook teleported showed
   * exactly the half that needed no explaining.
   *
   * @param {string|Array<{from: string, to: string}>} from square, or the
   *   whole list of segments
   * @param {string} [to] destination, when called with two squares
   * @param {{from: string, to: string}} [also] a second piece moving with the
   *   first — the rook's hop in a castle
   * @param {{sq: string, piece: {type: string, color: string}}} [taken] the
   *   man this move captured, and where he stood (not `to` for en passant).
   *   7.7 §9: he fades out under the arriving piece over the same window,
   *   instead of being gone before it has left its square. The model has
   *   already moved on when this is called, so the caller has to say who it was.
   */
  function animateMove(from, to, also, taken) {
    if (!_canvas || !_model || !from) return;
    const segs = Array.isArray(from)
      ? from.filter((sg) => sg && sg.from && sg.to)
      : (to ? [{ from, to }] : []);
    if (Array.isArray(from) && also) segs.push(also);
    else if (also && also.from && also.to) segs.push(also);
    if (!segs.length) return;
    // Land the pieces with no glide. Deliberately no draw() here: the caller
    // repaints from the updated model a moment later, and drawing now would
    // paint the pre-move position for that moment.
    if (_reduceMotion) { _anim = null; return; }
    _anim = { segs, taken: taken && taken.sq && taken.piece ? taken : null,
      start: (typeof performance !== "undefined" ? performance.now() : 0), dur: slideMs() };
    const step = () => {
      if (!_anim) return;
      const now = typeof performance !== "undefined" ? performance.now() : _anim.start + _anim.dur;
      if (now - _anim.start >= _anim.dur) { _anim = null; draw(); return; }
      draw();
      requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }
  function cancelAnim() { _anim = null; _rebound = null; }

  /**
   * v8-0-plan A5: the board's small semantic motions — what changed, said
   * once, on the one curve:
   *   sel     a piece picked up lifts a little, and its legal squares fade in
   *           (--dur-quick);
   *   pulse   a new check swells the glow under the king once (twice
   *           --dur-slow) — the moment of danger, not a standing alarm;
   *   badge   a result or a puzzle's ✓ / ✗ grows onto its corner (--dur-slow).
   * Each starts from the draw that first sees its state and runs its own few
   * frames; none starts under reduced motion, where the state is simply
   * drawn — and no frame is drawn that a state change did not ask for (the
   * board suite counts draws with reduced motion on).
   */
  const _fx = { sel: null, pulse: null, badge: null, keys: { sel: "", check: "", badge: "" } };
  let _fxFrame = 0;
  const pulseMs = () => 2 * durMs("--dur-slow");
  function fxAt(f, ms, now) { return f ? Math.max(0, Math.min(1, (now - f.start) / ms)) : 1; }
  function noteChanges(m, now) {
    const k = _fx.keys;
    const sel = m.selected ? m.selected + ":" + (m.legalTargets || []).join(",") : "";
    if (sel !== k.sel) { k.sel = sel; _fx.sel = sel && !_reduceMotion ? { start: now } : null; }
    const check = m.checkSquare && !m.success ? m.checkSquare + ":" + (m.lastMove ? m.lastMove.from + m.lastMove.to : "") : "";
    if (check !== k.check) { k.check = check; _fx.pulse = check && !_reduceMotion ? { start: now } : null; }
    const badge = badgesOf(m).filter((b) => b.reveal).map((b) => b.sq + b.kind).join(",");
    if (badge !== k.badge) { k.badge = badge; _fx.badge = badge && !_reduceMotion ? { start: now } : null; }
  }
  function fxRunning(now) {
    return (!!_fx.sel && now - _fx.sel.start < durMs("--dur-quick")) ||
      (!!_fx.pulse && now - _fx.pulse.start < pulseMs()) ||
      (!!_fx.badge && now - _fx.badge.start < durMs("--dur-slow"));
  }

  /**
   * The corner badges of a model: the analysis mark (annotation), a
   * puzzle move's ✓ / ✗ (mark) and the result on the kings (result). One
   * per square — the result wins over a mark on the same square.
   */
  const RESULT_PAINT = { win: ["judgeGood", "1"], loss: ["judgeBad", "0"], mate: ["judgeBad", "#"], draw: ["judgeDraw", "½"] };
  function badgesOf(m) {
    const out = [];
    for (const r of m.result || []) if (r && r.sq && RESULT_PAINT[r.kind]) out.push({ sq: r.sq, kind: r.kind, fill: RESULT_PAINT[r.kind][0], glyph: RESULT_PAINT[r.kind][1], reveal: true });
    if (m.mark && m.mark.sq) out.push({ sq: m.mark.sq, kind: m.mark.ok ? "ok" : "no", fill: m.mark.ok ? "judgeGood" : "judgeBad", shape: m.mark.ok ? "tick" : "cross", reveal: true });
    if (m.annotation && JUDGE_PAINT[m.annotation.tag]) out.push({ sq: m.annotation.sq, kind: m.annotation.tag, fill: JUDGE_PAINT[m.annotation.tag], glyph: m.annotation.tag, reveal: false });
    return out.filter((b, i) => out.findIndex((o) => o.sq === b.sq) === i);
  }

  /**
   * Send a refused piece home from where the pointer let it go.
   * @param {object} piece the {type, color} being dragged
   * @param {string} to the square it came from
   * @param {number} x pointer position at the moment of the drop
   * @param {number} y
   */
  function reboundDrag(piece, to, x, y) {
    if (!_canvas || !_model || !piece || !to) return;
    if (_reduceMotion) { _rebound = null; return; }
    _rebound = { piece, to, x, y, start: (typeof performance !== "undefined" ? performance.now() : 0), dur: slideMs() };
    const step = () => {
      if (!_rebound) return;
      const now = typeof performance !== "undefined" ? performance.now() : _rebound.start + _rebound.dur;
      if (now - _rebound.start >= _rebound.dur) { _rebound = null; draw(); return; }
      draw();
      requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  function resizeCanvas() {
    if (!_canvas) return;
    const rect = _canvas.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    const px = Math.max(200, Math.round(Math.min(rect.width, rect.height) * dpr));
    if (_canvas.width !== px) { _canvas.width = px; _canvas.height = px; }
  }

  /** screen row/col (0 top-left) → square name, honoring flip */
  function squareAt(sr, sc, flipped) {
    const r = flipped ? 7 - sr : sr;
    const c = flipped ? 7 - sc : sc;
    return FILES[c] + (8 - r);
  }

  /** square name → screen row/col */
  function screenPos(sq, flipped) {
    const c = FILES.indexOf(sq[0]);
    const r = 8 - Number(sq[1]);
    return flipped ? { sr: 7 - r, sc: 7 - c } : { sr: r, sc: c };
  }

  /**
   * 29.0 M1: pure arrow geometry — straight arrows or L-shaped rounded-corner
   * knight arrows (2-square leg first, 1-square leg into destination), with tip
   * pull-back when multiple arrows share the same target square.
   */
  function arrowGeometry(from, to, flipped, step, sharedCount = 1) {
    const a = screenPos(from, flipped);
    const b = screenPos(to, flipped);
    const ax = a.sc * step + step / 2, ay = a.sr * step + step / 2;
    const bx = b.sc * step + step / 2, by = b.sr * step + step / 2;
    const dc = b.sc - a.sc, dr = b.sr - a.sr;
    const knight = (Math.abs(dc) === 1 && Math.abs(dr) === 2) || (Math.abs(dc) === 2 && Math.abs(dr) === 1);
    const pull = sharedCount > 1 ? step * 0.14 : step * 0.06;
    const head = step * 0.3;
    if (knight) {
      const mx = Math.abs(dc) === 2 ? bx : ax;
      const my = Math.abs(dc) === 2 ? ay : by;
      const d1 = Math.hypot(mx - ax, my - ay) || 1;
      const u1x = (mx - ax) / d1, u1y = (my - ay) / d1;
      const d2 = Math.hypot(bx - mx, by - my) || 1;
      const u2x = (bx - mx) / d2, u2y = (by - my) / d2;
      const ang = Math.atan2(u2y, u2x);
      const tx = bx - u2x * pull, ty = by - u2y * pull;
      const r = step * 0.24;
      return {
        knight: true,
        start: [ax + u1x * step * 0.24, ay + u1y * step * 0.24],
        c1: [mx - u1x * r, my - u1y * r],
        corner: [mx, my],
        c2: [mx + u2x * r, my + u2y * r],
        end: [tx - u2x * head * 0.8, ty - u2y * head * 0.8],
        tip: [tx, ty],
        ang,
        head,
      };
    }
    const ang = Math.atan2(by - ay, bx - ax);
    const tx = bx - Math.cos(ang) * pull, ty = by - Math.sin(ang) * pull;
    return {
      knight: false,
      start: [ax + Math.cos(ang) * step * 0.24, ay + Math.sin(ang) * step * 0.24],
      end: [tx - Math.cos(ang) * head * 0.8, ty - Math.sin(ang) * head * 0.8],
      tip: [tx, ty],
      ang,
      head,
    };
  }

  /** canvas-pixel coords → square name | null */
  function cellAt(x, y) {
    if (!_canvas || !_model) return null;
    const m = _model();
    const w = _canvas.width;
    const step = w / 8;
    const sc = Math.floor(x / step);
    const sr = Math.floor(y / step);
    if (sr < 0 || sr > 7 || sc < 0 || sc > 7) return null;
    return squareAt(sr, sc, m.flipped);
  }

  /**
   * Fill the frame's coordinate gutters, reordering them when the board flips.
   * Rebuilt only when the orientation actually changes — draw() runs on every
   * animation frame during a move.
   */
  let coordFlip = null;
  function drawCoords(flipped, on) {
    // 6.0: the gutters can be emptied (v6-plan Q2.8) — `null` marks "nothing
    // drawn" so switching back on repaints for the current orientation
    const key = on === false ? "off" : !!flipped;
    if (coordFlip === key) return;
    coordFlip = key;
    const files = typeof document !== "undefined" && document.getElementById("coord-files");
    const ranks = typeof document !== "undefined" && document.getElementById("coord-ranks");
    if (!files || !ranks) return;
    if (on === false) { files.replaceChildren(); ranks.replaceChildren(); return; }
    const fs = FILES.split("");
    const rs = ["8", "7", "6", "5", "4", "3", "2", "1"];
    const span = (t) => {
      const el = document.createElement("span");
      el.textContent = t;
      return el;
    };
    files.replaceChildren(...(coordFlip ? fs.slice().reverse() : fs).map(span));
    ranks.replaceChildren(...(coordFlip ? rs.slice().reverse() : rs).map(span));
  }

  function draw() {
    if (!_canvas || !_model) return;
    if (!_shown) return;
    const m = _model();
    const _drag = m.drag || null;
    const now = typeof performance !== "undefined" ? performance.now() : 0;
    noteChanges(m, now);
    const P = paint();
    const ctx = _canvas.getContext("2d");
    const w = _canvas.width;
    const step = w / 8;
    // integer cell edges: fractional fillRect boundaries land between device
    // pixels and antialias into soft seams at some board sizes
    const edge = (i) => Math.round(i * step);
    const cellRect = (sr, sc) => [edge(sc), edge(sr), edge(sc + 1) - edge(sc), edge(sr + 1) - edge(sr)];
    // squares — two flat colours (17.0 T: the textures over them are gone)
    for (let sr = 0; sr < 8; sr++) {
      for (let sc = 0; sc < 8; sc++) {
        ctx.fillStyle = (sr + sc) % 2 === 0 ? P.light : P.dark;
        ctx.fillRect(...cellRect(sr, sc));
      }
    }
    // last-move tint
    if (m.lastMove) {
      for (const sq of [m.lastMove.from, m.lastMove.to]) {
        const { sr, sc } = screenPos(sq, m.flipped);
        ctx.fillStyle = P.last;
        ctx.fillRect(...cellRect(sr, sc));
      }
    }
    // selection
    if (m.selected) {
      const { sr, sc } = screenPos(m.selected, m.flipped);
      ctx.fillStyle = P.sel;
      ctx.fillRect(...cellRect(sr, sc));
    }
    // 29.0 M1: highlight legal drop-target square while dragging a piece
    if (_drag && _drag.over && _drag.legal && _drag.over !== m.selected) {
      const { sr, sc } = screenPos(_drag.over, m.flipped);
      ctx.save();
      ctx.globalAlpha = 0.45;
      ctx.fillStyle = P.sel;
      ctx.fillRect(...cellRect(sr, sc));
      ctx.restore();
    }
    // Check highlight (radial under the king). Checkmate gets the same wash
    // plus a ring: until 1.22.1 the end of the game looked exactly like being
    // checked once, which is the wrong emphasis for the one frame a player is
    // most likely to sit and look at.
    //
    // 7.7 §6: a glow, not a wash. The gradient used to start at the token's
    // own alpha (.52) and fade linearly to the square's edge, which on screen
    // was a red square with softened corners — "flat" in the walk-through.
    // Now it is Lichess's shape: a hot core under the king, the token's
    // strength by a third of the way out, gone before the corners. Still one
    // square, still through cellRect(): the glow is clipped to the king's
    // square by the fill, so it never bleeds onto a neighbour.
    // v8-0-plan A5: not on a solved position (`success`) — a puzzle solved
    // by mate lit the mated king in the check's red, and that was the only
    // thing on the board saying "right". The ✓ says it now.
    if (m.checkSquare && !m.success) {
      const { sr, sc } = screenPos(m.checkSquare, m.flipped);
      const cx = sc * step + step / 2, cy = sr * step + step / 2;
      const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, step * 0.7);
      // the pulse: the hot core swells once and settles (see _fx)
      const pp = fxAt(_fx.pulse, pulseMs(), now);
      const swell = _fx.pulse && pp < 1 ? Math.sin(Math.PI * ease(pp)) : 0;
      g.addColorStop(0, fade(P.check, 0.95));
      g.addColorStop(0.3 + 0.35 * swell, P.check);
      g.addColorStop(1, fade(P.check));
      ctx.fillStyle = g;
      ctx.fillRect(...cellRect(sr, sc));
      if (m.mated) {
        ctx.beginPath();
        ctx.arc(cx, cy, step * MARK.ring, 0, Math.PI * 2);
        ctx.strokeStyle = P.check;
        ctx.lineWidth = step * MARK.line;
        ctx.stroke();
      }
    }
    // Coordinates are no longer painted here: they are printed on the frame
    // around the board (see .coords in styles.css), which is where a real
    // board has them and where they cannot sit on top of the a1/h1 rooks.
    drawCoords(m.flipped, m.coords !== false);
    // v11-0-plan M: a won game's king stands in a small glow — the quiet
    // celebration (no confetti), grown in with the result badges and drawn
    // under the man. Under reduced motion it is simply there.
    for (const r of m.result || []) {
      if (!r || r.kind !== "win" || !r.sq) continue;
      const { sr, sc } = screenPos(r.sq, m.flipped);
      const cx = sc * step + step / 2, cy = sr * step + step / 2;
      const a = 0.42 * ease(fxAt(_fx.badge, durMs("--dur-slow"), now));
      const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, step * 0.62);
      g.addColorStop(0, fade(P.judgeGood, a));
      g.addColorStop(0.55, fade(P.judgeGood, a * 0.45));
      g.addColorStop(1, fade(P.judgeGood, 0));
      ctx.fillStyle = g;
      ctx.fillRect(...cellRect(sr, sc));
    }
    // pieces: crisp vector sprites, Unicode glyphs only while sprites decode
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = Math.round(step * 0.78) + "px 'Segoe UI Symbol', 'Apple Color Emoji', serif";
    const spriteSize = Math.max(8, Math.round(step));
    /**
     * The shadow that says a piece is standing ON something.
     *
     * ctx.shadowColor appeared exactly once in this whole file, in the drag
     * branch — so thirty-two pieces sat directly on flat colour with no
     * contact at all, while the frame around them had a gradient, an outer
     * shadow and an inner stroke. 缺陷 17. It is a very small ellipse: about
     * 2% of a square offset down, 6% blurred, and faint enough that nobody
     * will point at it — which is the difference between "a wooden board" and
     * "two shades of brown".
     */
    function paintContactShadow(x, y, sz) {
      // v8-2-plan F3: blurred once per size and board, then stamped. A blur
      // filter per piece was nearly all of a frame without a GPU — 32 of
      // them, 0.45–0.7 s in headless Chromium; a stamp is a copy.
      let c = _sprites[sz];
      if (!c) {
        // a square of the sprite's size holds the ellipse and its 3σ of blur
        c = _sprites[sz] = document.createElement("canvas");
        c.width = c.height = sz;
        const s = c.getContext("2d");
        s.fillStyle = P.pieceShadow;
        s.filter = "blur(" + (step * 0.06).toFixed(2) + "px)";
        s.ellipse(sz / 2, sz / 2, sz * 0.30, sz * 0.09, 0, 0, Math.PI * 2);
        s.fill();
      }
      ctx.drawImage(c, x - sz / 2, y - sz * 0.17); // centred 0.33 below
    }

    function paintPiece(piece, x, y, scale) {
      // 6.0 blindfold (v6-plan Q2.8): the marks, the cursor and the drag still
      // draw — only the men are withheld, which is the whole exercise
      if (m.blind) return;
      const k = scale || 1;
      // Rastered at the size it is drawn at. Until 2.0 the lifted piece was
      // the board sprite scaled up 12% at draw time, which made the one piece
      // under the pointer the only stretched bitmap on the board. 缺陷 18.
      const sz = k === 1 ? spriteSize : Math.round(spriteSize * k);
      const sprite = spriteFor(piece.color + piece.type, sz);
      if (sprite) {
        if (k === 1) paintContactShadow(x, y, sz); // the drag has its own, larger
        ctx.drawImage(sprite, Math.round(x - sz / 2), Math.round(y - sz / 2));
        return;
      }
      const glyph = GLYPHS[piece.type];
      if (piece.color === "w") {
        ctx.fillStyle = "#f8f8f4";
        ctx.strokeStyle = "rgba(20,20,20,0.85)";
      } else {
        ctx.fillStyle = "#1d1d1b";
        ctx.strokeStyle = "rgba(255,255,255,0.30)";
      }
      ctx.lineWidth = Math.max(1, step * MARK.hair);
      ctx.strokeText(glyph, x, y + step * 0.04);
      ctx.fillText(glyph, x, y + step * 0.04);
    }
    let dragPiece = null, lifted = null;
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const piece = m.position[r][c];
        if (!piece) continue;
        const sq = FILES[c] + (8 - r);
        if (_drag && _drag.from === sq) { dragPiece = piece; continue; } // ghost drawn last
        if (m.selected === sq && !_drag) { lifted = { piece, sq }; continue; } // lifted, drawn over its neighbours
        if (_anim && _anim.segs.some((sg) => sg.to === sq)) continue; // drawn interpolated below
        const { sr, sc } = screenPos(sq, m.flipped);
        paintPiece(piece, sc * step + step / 2, sr * step + step / 2);
      }
    }
    // v8-0-plan A5: the piece picked up stands a little proud of the board —
    // raised by 5% of a square with its shadow let out under it, over
    // --dur-quick (at once under reduced motion: a lift is a state)
    if (lifted) {
      const e = ease(fxAt(_fx.sel, durMs("--dur-quick"), now));
      const { sr, sc } = screenPos(lifted.sq, m.flipped);
      ctx.save();
      ctx.shadowColor = P.pieceShadow;
      ctx.shadowBlur = step * 0.1 * e;
      ctx.shadowOffsetY = step * 0.05 * e;
      paintPiece(lifted.piece, sc * step + step / 2, sr * step + step / 2 - step * 0.05 * e);
      ctx.restore();
    }
    // sliding pieces: interpolate each from→to over the animation window
    if (_anim) {
      const t = ease(Math.max(0, Math.min(1, (now - _anim.start) / _anim.dur)));
      // the captured man, fading under whoever is arriving — drawn first so
      // the mover passes over him (animateMove's `taken`)
      const lands = (sq) => { const r = m.position[8 - Number(sq[1])]; return !!(r && r[FILES.indexOf(sq[0])]); };
      if (_anim.taken && _anim.segs.some((sg) => lands(sg.to))) {
        const { sr, sc } = screenPos(_anim.taken.sq, m.flipped);
        // v11-0-plan M: and it sinks as it goes — a fifth smaller by the end,
        // about its own centre (a transform, not a third sprite size)
        const cx = sc * step + step / 2, cy = sr * step + step / 2, k = 1 - 0.2 * t;
        ctx.save();
        ctx.globalAlpha = 1 - t;
        ctx.translate(cx, cy);
        ctx.scale(k, k);
        paintPiece(_anim.taken.piece, 0, 0);
        ctx.restore();
      }
      let painted = 0;
      for (const sg of _anim.segs) {
        const c = FILES.indexOf(sg.to[0]);
        const r = 8 - Number(sg.to[1]);
        const piece = m.position[r] && m.position[r][c];
        if (!piece) continue;
        const a = screenPos(sg.from, m.flipped);
        const b = screenPos(sg.to, m.flipped);
        const sc = a.sc + (b.sc - a.sc) * t;
        const sr = a.sr + (b.sr - a.sr) * t;
        paintPiece(piece, sc * step + step / 2, sr * step + step / 2);
        painted++;
      }
      // the model moved on under us (undo, jump, new game) — drop the animation
      if (!painted) _anim = null;
    }
    // lesson success flash
    if (m.flashSquare) {
      const { sr, sc } = screenPos(m.flashSquare, m.flipped);
      ctx.fillStyle = P.flash;
      // through cellRect() like every other square fill — this was the one
      // site that painted on fractional edges, so the flash could show a soft
      // seam against its neighbours at some board sizes. Defect 10.
      ctx.fillRect(...cellRect(sr, sc));
    }
    // lesson stars: big on empty squares, tucked in the corner on occupied ones
    if (m.stars && m.stars.length) {
      for (const sq of m.stars) {
        const { sr, sc } = screenPos(sq, m.flipped);
        const c = FILES.indexOf(sq[0]);
        const r = 8 - Number(sq[1]);
        const occupied = !!m.position[r][c];
        const cx = occupied ? sc * step + step * 0.8 : sc * step + step / 2;
        const cy = occupied ? sr * step + step * 0.2 : sr * step + step / 2;
        starPath(ctx, cx, cy, occupied ? step * 0.16 : step * 0.3);
        ctx.fillStyle = P.star;
        ctx.fill();
        ctx.strokeStyle = P.starEdge;
        ctx.lineWidth = Math.max(1, step * MARK.hair);
        ctx.stroke();
      }
    }
    // one arrow, for the engine's hint and for the player's own: straight or
    // knight L-shaped with rounded corner, pulled back when sharing a target
    function paintArrow(from, to, colour, sharedCount = 1) {
      const g = arrowGeometry(from, to, m.flipped, step, sharedCount);
      // one outline — shaft and head are the same shape, so nothing overlaps
      const h = step * MARK.arrow / 2, n = g.ang + Math.PI / 2, cx = Math.cos(g.ang), cy = Math.sin(g.ang), nx = Math.cos(n), ny = Math.sin(n);
      const L = g.head * 0.92, W = g.head * 0.56, bx = g.tip[0] - cx * L, by = g.tip[1] - cy * L;
      ctx.fillStyle = colour;
      ctx.beginPath();
      if (g.knight) {
        const a1 = Math.atan2(g.corner[1] - g.start[1], g.corner[0] - g.start[0]), px = Math.cos(a1 + Math.PI / 2), py = Math.sin(a1 + Math.PI / 2);
        const off = (p, k, vx, vy) => [p[0] + vx * h * k, p[1] + vy * h * k];
        const cor = (k) => [g.corner[0] + (px + nx) * h * k, g.corner[1] + (py + ny) * h * k];
        const q = (p) => ctx.lineTo(p[0], p[1]), c = (m0, p) => ctx.quadraticCurveTo(m0[0], m0[1], p[0], p[1]);
        ctx.arc(g.start[0], g.start[1], h, a1 + Math.PI / 2, a1 - Math.PI / 2);
        q(off(g.c1, -1, px, py)); c(cor(-1), off(g.c2, -1, nx, ny)); q([bx - nx * h, by - ny * h]);
        q([bx - nx * W, by - ny * W]); q(g.tip); q([bx + nx * W, by + ny * W]);
        q([bx + nx * h, by + ny * h]); q(off(g.c2, 1, nx, ny)); c(cor(1), off(g.c1, 1, px, py));
      } else {
        ctx.arc(g.start[0], g.start[1], h, n, n + Math.PI);
        ctx.lineTo(bx - nx * h, by - ny * h); ctx.lineTo(bx - nx * W, by - ny * W); ctx.lineTo(g.tip[0], g.tip[1]);
        ctx.lineTo(bx + nx * W, by + ny * W); ctx.lineTo(bx + nx * h, by + ny * h);
      }
      ctx.closePath();
      ctx.fill();
    }
    const targetCounts = {};
    if (m.shapes) {
      for (const a of m.shapes.arrows || []) targetCounts[a.to] = (targetCounts[a.to] || 0) + 1;
    }
    if (m.hintMove) targetCounts[m.hintMove.to] = (targetCounts[m.hintMove.to] || 0) + 1;
    // the player's annotations (v6-plan Q2.4): circles at the one ring
    // radius in the bold weight, arrows as above, colours from the theme
    if (m.shapes) {
      for (const c of m.shapes.circles || []) {
        const { sr, sc } = screenPos(c.sq, m.flipped);
        ctx.beginPath();
        ctx.arc(sc * step + step / 2, sr * step + step / 2, step * MARK.ring, 0, Math.PI * 2);
        ctx.strokeStyle = P[SHAPE_PAINT[c.color] || "shapeG"];
        ctx.lineWidth = step * MARK.bold;
        ctx.stroke();
      }
      for (const a of m.shapes.arrows || []) paintArrow(a.from, a.to, P[SHAPE_PAINT[a.color] || "shapeG"], targetCounts[a.to] || 1);
    }
    // engine hint arrow on top of pieces
    if (m.hintMove) paintArrow(m.hintMove.from, m.hintMove.to, P.hint, targetCounts[m.hintMove.to] || 1);
    _lastHint = m.hintMove ? m.hintMove.from + m.hintMove.to : null;
    // 7.7 §5: the analysis mark of the move that led here, as a badge in the
    // top-right corner of the square it landed on — where Lichess and
    // Chess.com put it, so the eye that follows the last-move tint finds it.
    // The marks the analysis has (?! ? ??, and since v8-0-plan A4 a graded
    // pass's !! and !), coloured from the same --judge-* scale as the move
    // list; the glyph takes whichever side ink reads on that fill. Drawn
    // inside the square, so a1–h8 corners never clip it.
    // v8-0-plan A5: the same corner carries a puzzle move's ✓ (green) or
    // ✗ (red), and at the end of a game the result on each king — 1 / 0,
    // # for the mated one, ½ for a draw. Those two grow onto the corner.
    const grow = ease(fxAt(_fx.badge, durMs("--dur-slow"), now));
    for (const b of badgesOf(m)) {
      const { sr, sc } = screenPos(b.sq, m.flipped);
      const k = b.reveal ? 0.6 + 0.4 * grow : 1;
      // 9.0 M1: the result and a puzzle move's verdict are the corner's
      // small badge (the analysis mark's size, ~24px on a desktop board) —
      // the ring the check already draws carries the mated king
      // 10.1 B2: a size smaller each (0.15 → 0.13, 0.19 → 0.16 of a square):
      // at 0.38 of the square's width the analysis mark covered the top of
      // a tall piece's head — the king's cross, the queen's crown
      const r = step * (b.reveal ? 0.13 : 0.16) * k;
      const cx = (sc + 1) * step - step * (b.reveal ? 0.19 : 0.22), cy = sr * step + step * (b.reveal ? 0.19 : 0.22);
      const fill = P[b.fill];
      ctx.save();
      if (b.reveal) ctx.globalAlpha = grow;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fillStyle = fill;
      ctx.fill();
      ctx.lineWidth = Math.max(1, step * MARK.hair);
      ctx.strokeStyle = P.cursorEdge;
      ctx.stroke();
      const ink = luminance(fill) > 0.4 ? P.sideBlack : P.sideWhite;
      if (b.shape) {
        // drawn, not typed: ✓ and ✗ are not in every face the page may fall back to
        ctx.strokeStyle = ink;
        ctx.lineWidth = r * 0.28;
        ctx.lineCap = "round";
        ctx.lineJoin = "round";
        ctx.beginPath();
        if (b.shape === "tick") {
          ctx.moveTo(cx - r * 0.45, cy + r * 0.02);
          ctx.lineTo(cx - r * 0.12, cy + r * 0.36);
          ctx.lineTo(cx + r * 0.48, cy - r * 0.34);
        } else {
          ctx.moveTo(cx - r * 0.36, cy - r * 0.36); ctx.lineTo(cx + r * 0.36, cy + r * 0.36);
          ctx.moveTo(cx + r * 0.36, cy - r * 0.36); ctx.lineTo(cx - r * 0.36, cy + r * 0.36);
        }
        ctx.stroke();
      } else {
        ctx.fillStyle = ink;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.font = "600 " + Math.round(r * (b.glyph.length > 1 ? 0.95 : 1.25)) + "px " + P.font;
        ctx.fillText(b.glyph, cx, cy + r * 0.04);
      }
      ctx.restore();
    }
    // The dragged piece follows the pointer above everything else, lifted:
    // a shadow and a little scale, so it reads as picked UP rather than as a
    // copy sliding under the glass.
    if (_drag && dragPiece) {
      ctx.save();
      ctx.shadowColor = "rgba(0,0,0,0.38)";
      ctx.shadowBlur = step * 0.14;
      ctx.shadowOffsetY = step * 0.06;
      paintPiece(dragPiece, _drag.x, _drag.y, LIFT);
      ctx.restore();
    }
    // A piece dropped where it cannot go returns to where it came from. It
    // used to vanish from under the pointer and reappear on its old square,
    // which reads as a glitch rather than as "no".
    if (_rebound) {
      const t = ease(Math.max(0, Math.min(1, (now - _rebound.start) / _rebound.dur)));
      const { sr, sc } = screenPos(_rebound.to, m.flipped);
      const tx = sc * step + step / 2, ty = sr * step + step / 2;
      ctx.save();
      ctx.globalAlpha = 1 - t * 0.25;
      paintPiece(_rebound.piece, _rebound.x + (tx - _rebound.x) * t,
        _rebound.y + (ty - _rebound.y) * t, LIFT - (LIFT - 1) * t);
      ctx.restore();
    }
    // keyboard cursor: a focus ring that must stay readable on both square
    // colours and on top of pieces, so it is drawn as a double stroke
    if (m.cursor) {
      const { sr, sc } = screenPos(m.cursor, m.flipped);
      const x = edge(sc), y = edge(sr);
      const w2 = edge(sc + 1) - x, h2 = edge(sr + 1) - y;
      const lw = Math.max(2, step * MARK.line);
      ctx.strokeStyle = P.cursorEdge;
      ctx.lineWidth = lw * 1.8;
      ctx.strokeRect(x + lw, y + lw, w2 - lw * 2, h2 - lw * 2);
      ctx.strokeStyle = P.cursor;
      ctx.lineWidth = lw;
      ctx.strokeRect(x + lw, y + lw, w2 - lw * 2, h2 - lw * 2);
    }
    // The square under a dragged piece. A drop is a commitment made with the
    // pointer somewhere over a 60-pixel square, and until now nothing said
    // which square that was — the player found out by letting go.
    if (_drag && _drag.over) {
      const { sr, sc } = screenPos(_drag.over, m.flipped);
      const cx = sc * step + step / 2, cy = sr * step + step / 2;
      ctx.beginPath();
      ctx.arc(cx, cy, step * MARK.ring, 0, Math.PI * 2);
      ctx.strokeStyle = _drag.legal ? P.ring : P.cursor;
      ctx.globalAlpha = _drag.legal ? 0.95 : 0.3;
      ctx.lineWidth = step * (_drag.legal ? MARK.bold : MARK.hair);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
    // legal-move markers on top of pieces (capture ring / empty dot) —
    // v8-0-plan A5: faded in with the lift, not stamped on
    if (m.legalTargets && m.legalTargets.length) {
      ctx.save();
      ctx.globalAlpha = ease(fxAt(_fx.sel, durMs("--dur-quick"), now));
      for (const sq of m.legalTargets) {
        const { sr, sc } = screenPos(sq, m.flipped);
        const c = FILES.indexOf(sq[0]);
        const r = 8 - Number(sq[1]);
        const occupied = !!m.position[r][c];
        const cx = sc * step + step / 2, cy = sr * step + step / 2;
        ctx.beginPath();
        if (occupied) {
          ctx.arc(cx, cy, step * MARK.ring, 0, Math.PI * 2);
          ctx.strokeStyle = P.ring;
          ctx.lineWidth = step * MARK.bold;
          ctx.stroke();
        } else {
          ctx.arc(cx, cy, step * MARK.dot, 0, Math.PI * 2);
          ctx.fillStyle = P.dot;
          ctx.fill();
        }
      }
      ctx.restore();
    }
    // a motion under way asks for its next frame (one at a time)
    if (!_fxFrame && fxRunning(now) && typeof requestAnimationFrame === "function") {
      _fxFrame = requestAnimationFrame(() => { _fxFrame = 0; draw(); });
    }
  }

  /**
   * The surface, in three groups.
   *
   *   paint      draw() — "here is the model, put it on screen". Everything
   *              the board shows is in the model it reads: the position, the
   *              selection, the legal targets, the last move, the check, the
   *              hint arrow, the stars, the flash, the cursor, and since 1.25
   *              the drag. Nothing is pushed in ahead of time.
   *   lifecycle  attach() / resizeCanvas() / invalidatePaint() / setPieceSet() — the canvas
   *              itself, its backing store, and the theme colours it caches.
   *   effects    animateMove() / reboundDrag() / cancelAnim() — the three
   *              things that are genuinely time, not state. An animation is
   *              not a fact about the position; it is a thing that happens to
   *              it, and it ends.
   *   hit test   cellAt() — the inverse of paint, and the only reason the app
   *              needs to know the board's geometry at all.
   */
  export const ChessBoardView = { draw, cover, attach, resizeCanvas, invalidatePaint,
    animateMove, reboundDrag, cancelAnim, cellAt, arrowGeometry, setPieceSet, setSvgs, pieceSrc, screenCell, stats };
