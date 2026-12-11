/*
 * The doodle hamster.
 *
 * Every line is generated with a little seeded wobble so it looks drawn with a pen.
 * buildSVG() returns the whole character; variants() returns a few alternative
 * wobbles of every path, which the renderer cycles through ("line boil") so the
 * drawing looks alive. Colour fills are offset from the ink, like a print that's
 * slightly out of register.
 *
 * Works in the browser (window.Hamster) and in Node (require), so
 * scripts/make-icon.js can draw the app icon from the same source.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.Hamster = api;
})(typeof self !== 'undefined' ? self : this, () => {
  'use strict';

  const INK = '#1d1a1a';
  const FUR = '#f4b183';
  const BELLY = '#fff6e8';
  const CHEEK = '#e8676b';
  const NOSE = '#f29b9b';

  // ---------------------------------------------------------------- pen helpers
  function rng(seed) {
    let s = (Math.abs(Math.floor(seed) * 7919 + 13) % 2147483646) + 1;
    return () => {
      s = (s * 16807) % 2147483647;
      return s / 2147483647;
    };
  }
  const f = (n) => n.toFixed(1);

  /** Catmull-Rom spline through points -> cubic Bézier path. */
  function spline(pts, closed) {
    const P = closed
      ? [pts[pts.length - 1], ...pts, pts[0], pts[1]]
      : [pts[0], ...pts, pts[pts.length - 1]];
    let d = `M${f(P[1][0])} ${f(P[1][1])}`;
    for (let i = 1; i < P.length - 2; i++) {
      const [p0, p1, p2, p3] = [P[i - 1], P[i], P[i + 1], P[i + 2]];
      d += ` C${f(p1[0] + (p2[0] - p0[0]) / 6)} ${f(p1[1] + (p2[1] - p0[1]) / 6)}`
        + ` ${f(p2[0] - (p3[0] - p1[0]) / 6)} ${f(p2[1] - (p3[1] - p1[1]) / 6)}`
        + ` ${f(p2[0])} ${f(p2[1])}`;
    }
    return closed ? `${d} Z` : d;
  }

  /** A hand-drawn ellipse. amp = how shaky the hand is. */
  function blob(cx, cy, rx, ry, seed, amp = 1, n = 14) {
    const r = rng(seed);
    const phase = r() * Math.PI * 2;
    const pts = [];
    for (let i = 0; i < n; i++) {
      const t = phase + (i / n) * Math.PI * 2;
      const k = 1 + ((r() - 0.5) * amp * 2) / Math.max(rx, ry);
      pts.push([cx + Math.cos(t) * rx * k + (r() - 0.5) * amp * 0.6, cy + Math.sin(t) * ry * k + (r() - 0.5) * amp * 0.6]);
    }
    return spline(pts, true);
  }

  /** A hand-drawn stroke through the given points. */
  function line(points, seed, amp = 0.4, closed = false) {
    const r = rng(seed);
    return spline(points.map(([x, y]) => [x + (r() - 0.5) * amp * 2, y + (r() - 0.5) * amp * 2]), closed);
  }

  // ---------------------------------------------------------------- parts (120x120 canvas)
  const PARTS = {
    shadow: (s) => line([[38, 112.5], [60, 114.5], [82, 112.5]], s + 1, 0.5),
    footL: (s) => blob(46, 106.5, 7.5, 4.2, s + 2, 0.4, 9),
    footR: (s) => blob(74, 106.5, 7.5, 4.2, s + 3, 0.4, 9),
    earL: (s) => blob(35, 44, 9.5, 8.5, s + 4, 0.6, 10),
    earR: (s) => blob(85, 44, 9.5, 8.5, s + 5, 0.6, 10),
    earInL: (s) => line([[30.5, 46], [35, 41.5], [39.5, 46]], s + 6, 0.35),
    earInR: (s) => line([[80.5, 46], [85, 41.5], [89.5, 46]], s + 7, 0.35),
    armL: (s) => line([[25, 82], [12, 68], [8, 56]], s + 8, 0.4),
    armR: (s) => line([[95, 82], [108, 68], [112, 56]], s + 9, 0.4),
    handL: (s) => blob(7.5, 52.5, 4.6, 4.2, s + 10, 0.3, 8),
    handR: (s) => blob(112.5, 52.5, 4.6, 4.2, s + 11, 0.3, 8),
    body: (s) => blob(60, 74, 41, 33, s + 12, 0.85, 16),
    belly: (s) => blob(60, 88, 21, 14, s + 13, 0.7, 12),
    cheekL: (s) => `${line([[34, 77.5], [39.5, 76]], s + 14, 0.3)} ${line([[35, 81.5], [40.5, 80.2]], s + 15, 0.3)}`,
    cheekR: (s) => `${line([[86, 77.5], [80.5, 76]], s + 16, 0.3)} ${line([[85, 81.5], [79.5, 80.2]], s + 17, 0.3)}`,
    eyeL: (s) => blob(46, 70, 2.9, 3.2, s + 18, 0.25, 7),
    eyeR: (s) => blob(74, 70, 2.9, 3.2, s + 19, 0.25, 7),
    joyL: (s) => line([[41, 72], [46, 66.5], [51, 72]], s + 20, 0.3),
    joyR: (s) => line([[69, 72], [74, 66.5], [79, 72]], s + 21, 0.3),
    excL: (s) => line([[41.5, 65.5], [49, 70], [41.5, 74.5]], s + 22, 0.3),
    excR: (s) => line([[78.5, 65.5], [71, 70], [78.5, 74.5]], s + 23, 0.3),
    sleepL: (s) => line([[41, 70], [46, 73.2], [51, 70]], s + 24, 0.3),
    sleepR: (s) => line([[69, 70], [74, 73.2], [79, 70]], s + 25, 0.3),
    wideL: (s) => blob(46, 70, 4.8, 5, s + 26, 0.3, 9),
    wideR: (s) => blob(74, 70, 4.8, 5, s + 27, 0.3, 9),
    nose: (s) => blob(60, 75.4, 2, 1.4, s + 28, 0.15, 6),
    mouth: (s) => line([[56.5, 78.4], [58.3, 80.8], [60, 78.8], [61.7, 80.8], [63.5, 78.4]], s + 29, 0.25),
    mouthOpen: (s) => blob(60, 82, 3.9, 4.5, s + 30, 0.35, 8),
    // little hands held together in front of the chest
    pawL: (s) => blob(54, 94, 3.9, 3.3, s + 31, 0.25, 8),
    pawR: (s) => blob(66, 94, 3.9, 3.3, s + 32, 0.25, 8),
    act1: (s) => line([[47.5, 33], [43.5, 26]], s + 33, 0.3),
    act2: (s) => line([[14, 91], [5, 93.5]], s + 34, 0.3),
    act3: (s) => line([[72.5, 33], [76.5, 26]], s + 35, 0.3),
    act4: (s) => line([[106, 91], [115, 93.5]], s + 36, 0.3),
    bang: (s) => line([[60, 6], [59.6, 15], [60, 23]], s + 37, 0.5),
    bangDot: (s) => blob(60, 30, 2.3, 2.3, s + 38, 0.2, 6),
    q: (s) => line([[53.5, 12], [55.5, 6.5], [61.5, 5], [66, 9.5], [64, 15.5], [60, 18.5], [60, 23]], s + 39, 0.4),
    qDot: (s) => blob(60, 30, 2.3, 2.3, s + 40, 0.2, 6),
    sweat: (s) => line([[100, 37], [103.5, 45], [102, 49.5], [97.5, 49.5], [96.5, 45]], s + 41, 0.3, true),
    snot: (s) => blob(66.5, 83, 3.6, 3.6, s + 42, 0.25, 8),
    z1: (s) => line([[92, 26], [98, 25.5], [92, 32], [98.5, 31.5]], s + 43, 0.3),
    z2: (s) => line([[101, 11], [109, 10.5], [101, 19], [109.5, 18.5]], s + 44, 0.3),
  };

  const KEYS = Object.keys(PARTS);

  /** All path data for one wobble variant. */
  function shapes(variant) {
    const seed = variant * 97 + 5;
    const out = {};
    for (const k of KEYS) out[k] = PARTS[k](seed);
    return out;
  }

  function variants(n = 3) {
    return Array.from({ length: n }, (_, i) => shapes(i));
  }

  // ---------------------------------------------------------------- markup
  const INK_LINE = `fill="none" stroke="${INK}" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"`;
  const OFFSET = 'transform="translate(2.6 2.6)"';

  function buildSVG(variant = 0, opts = {}) {
    const { width = 100, height = 100, id = 'pet', className = 'hit' } = opts;
    const S = shapes(variant);
    const p = (key, attrs = '') => `<path data-p="${key}" d="${S[key]}" ${attrs}/>`;
    const filled = (key, fill) => `${p(key, `fill="${fill}" ${OFFSET}`)}${p(key, INK_LINE)}`;

    return `<svg xmlns="http://www.w3.org/2000/svg" id="${id}" class="${className}" viewBox="0 0 120 120" width="${width}" height="${height}" overflow="visible">
  <g id="shadowLine" opacity="0.3">${p('shadow', INK_LINE.replace('2.3', '1.8'))}</g>
  <g id="footL">${filled('footL', FUR)}</g>
  <g id="footR">${filled('footR', FUR)}</g>
  <g id="earL">${filled('earL', FUR)}${p('earInL', `fill="none" stroke="${CHEEK}" stroke-width="1.8" stroke-linecap="round"`)}</g>
  <g id="earR">${filled('earR', FUR)}${p('earInR', `fill="none" stroke="${CHEEK}" stroke-width="1.8" stroke-linecap="round"`)}</g>
  <g id="arms" display="none">
    <g id="armL">${p('armL', INK_LINE)}${filled('handL', FUR)}</g>
    <g id="armR">${p('armR', INK_LINE)}${filled('handR', FUR)}</g>
  </g>
  ${p('body', `fill="${FUR}" ${OFFSET}`)}
  ${p('belly', `fill="${BELLY}" transform="translate(1.8 1.8)"`)}
  ${p('body', INK_LINE)}
  <g id="cheeks" fill="none" stroke="${CHEEK}" stroke-width="1.9" stroke-linecap="round">${p('cheekL')}${p('cheekR')}</g>
  <g id="eyes" fill="${INK}">${p('eyeL')}${p('eyeR')}</g>
  <g id="eyesJoy" display="none">${p('joyL', INK_LINE)}${p('joyR', INK_LINE)}</g>
  <g id="eyesExcited" display="none">${p('excL', INK_LINE)}${p('excR', INK_LINE)}</g>
  <g id="eyesClosed" display="none">${p('sleepL', INK_LINE)}${p('sleepR', INK_LINE)}</g>
  <g id="eyesWide" display="none">${p('wideL', INK_LINE.replace('2.3', '2'))}${p('wideR', INK_LINE.replace('2.3', '2'))}<circle cx="46" cy="70.5" r="1.8" fill="${INK}"/><circle cx="74" cy="70.5" r="1.8" fill="${INK}"/></g>
  ${p('nose', `fill="${NOSE}" stroke="${INK}" stroke-width="1"`)}
  <g id="mouth">${p('mouth', INK_LINE.replace('2.3', '1.8'))}</g>
  <g id="mouthOpen" display="none">${p('mouthOpen', `fill="${INK}"`)}</g>
  <g id="paws">${p('pawL', `fill="${FUR}" stroke="${INK}" stroke-width="2" stroke-linejoin="round"`)}${p('pawR', `fill="${FUR}" stroke="${INK}" stroke-width="2" stroke-linejoin="round"`)}</g>
  <g id="action" display="none">${p('act1', INK_LINE)}${p('act2', INK_LINE)}${p('act3', INK_LINE)}${p('act4', INK_LINE)}</g>
  <g id="markBang" class="accent" display="none">${p('bang', 'fill="none" stroke-width="4.4" stroke-linecap="round"')}${p('bangDot', 'class="dot"')}</g>
  <g id="markQ" class="accent" display="none">${p('q', 'fill="none" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"')}${p('qDot', 'class="dot"')}</g>
  <g id="sweat" display="none">${p('sweat', `fill="#d4ecff" stroke="${INK}" stroke-width="1.6" stroke-linejoin="round"`)}</g>
  <g id="snot" display="none">${p('snot', `fill="#e6f4ff" fill-opacity="0.8" stroke="${INK}" stroke-width="1.5"`)}</g>
  <g id="zzz" display="none">${p('z1', INK_LINE.replace('2.3', '2'))}${p('z2', INK_LINE.replace('2.3', '2'))}</g>
</svg>`;
  }

  // ---------------------------------------------------------------- small doodles for reactions
  const FX = {
    heart: `<path d="M14 24 C5 17 3.5 10 8.5 7.5 C11.5 6 13.5 8 14 10.5 C14.8 8 17 6 20 7.6 C24.5 10 23 17 14 24 Z" fill="#ffc9c9" stroke="${CHEEK}" stroke-width="2" stroke-linejoin="round"/>`,
    note: `<g fill="none" stroke="${INK}" stroke-width="2" stroke-linecap="round"><path d="M11 21 L11.4 6 L21 4.5 L20.6 18"/></g><ellipse cx="8.4" cy="21.5" rx="3.4" ry="2.6" fill="${INK}"/><ellipse cx="18" cy="18.5" rx="3.4" ry="2.6" fill="${INK}"/>`,
    star: `<path d="M14 4 L16.6 11 L24 11.4 L18.2 16 L20.3 23.4 L14 19.2 L7.7 23.4 L9.8 16 L4 11.4 L11.4 11 Z" fill="#ffe08a" stroke="${INK}" stroke-width="1.8" stroke-linejoin="round"/>`,
    seed: `<path d="M14 4 C20 8 20 19 14 24 C8 19 8 8 14 4 Z" fill="#6b5a4e" stroke="${INK}" stroke-width="1.8"/><path d="M14 8 L14 20" stroke="#efe4d6" stroke-width="1.6" stroke-linecap="round"/>`,
  };
  function fx(type) {
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 28 28" width="26" height="26" overflow="visible">${FX[type] || FX.heart}</svg>`;
  }

  return { buildSVG, variants, fx, FX_TYPES: Object.keys(FX), colors: { INK, FUR, BELLY, CHEEK } };
});
