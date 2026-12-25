// A painted forest lake that follows the time of day, drawn entirely in code
// (no image files), so it is sharp on any screen size. The colors and the
// positions of the sun and moon come from sky-time.js.
//
// It is built from stacked transparent layers, back to front:
//   sky (gradient, stars, sun) → clouds (drift slowly) → far (mountains, lake)
//   → near (forest banks, big foreground pines) → life (fireflies, birds)
// Each layer moves a different amount with the mouse, which gives depth (parallax).

import { skyState, rgba, seasonOf } from './sky-time.js';

const TAU = Math.PI * 2;
const PAD = 28; // extra canvas around the edges so parallax never shows a gap
const SEED = 20261224;

const lerp = (a, b, t) => a + (b - a) * t;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// A palette hex color mixed with an [r, g, b] color, as a CSS color.
function blendRgba(hex, rgb, t) {
  const n = parseInt(hex.slice(1), 16);
  const a = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  return rgba(a.map((v, i) => lerp(v, rgb[i], t)));
}

function rng(seed) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Mountain ridge line via midpoint displacement. Returns values in [-1, 1].
function ridge(rand, roughness) {
  const size = 512;
  const pts = new Float32Array(size + 1);
  pts[0] = rand() * 2 - 1;
  pts[size] = rand() * 2 - 1;
  let amp = 1;
  for (let step = size; step > 1; step /= 2) {
    for (let i = step / 2; i < size; i += step) {
      pts[i] = (pts[i - step / 2] + pts[i + step / 2]) / 2 + (rand() * 2 - 1) * amp;
    }
    amp *= roughness;
  }
  let min = Infinity, max = -Infinity;
  for (const v of pts) { min = Math.min(min, v); max = Math.max(max, v); }
  return Array.from(pts, (v) => ((v - min) / (max - min)) * 2 - 1);
}

function sample(arr, f) {
  const x = clamp(f, 0, 1) * (arr.length - 1);
  const i = Math.floor(x);
  return lerp(arr[i], arr[Math.min(i + 1, arr.length - 1)], x - i);
}

// Pine tree silhouette: a trunk with drooping, slightly uneven branch tiers.
function pinePath(x, baseY, h, rand, { width, tierPx = 8 } = {}) {
  const p = new Path2D();
  const w = h * (width ?? 0.3 + rand() * 0.12);
  const tiers = clamp(Math.round(h / tierPx), 3, 64);
  const top = baseY - h;
  const crownBottom = baseY - h * 0.07;
  const tierH = (crownBottom - top) / tiers;
  const trunk = Math.max(0.6, w * 0.035);
  const right = [], left = [];
  const big = tierPx > 10;
  const phase = rand() * TAU;
  for (let i = 1; i <= tiers; i++) {
    const t = i / tiers;
    const y = top + (crownBottom - top) * t - tierH;
    // Gentle bulges along the height so the crown looks clumpy, not machined.
    const clump = 1 + (big ? 0.22 : 0.12) * Math.sin(t * tiers * 0.7 + phase);
    const spread = (w / 2) * Math.pow(t, 0.8) * clump;
    for (const [list, dir] of [[right, 1], [left, -1]]) {
      const s = spread * (big ? 0.55 + rand() * 0.8 : 0.72 + rand() * 0.56);
      const droop = tierH * (big ? 0.7 + rand() * 0.9 : 0.35 + rand() * 0.5);
      if (big) {
        // Each branch gets a softer, feathered tip.
        list.push([x + dir * s * 0.38, y], [x + dir * s * 0.75, y + droop * 0.45],
                  [x + dir * s * 0.68, y + droop * 0.62], [x + dir * s, y + droop]);
      } else {
        list.push([x + dir * s * 0.3, y], [x + dir * s, y + droop]);
      }
    }
  }
  p.moveTo(x, top - h * 0.015);
  for (const [px, py] of right) p.lineTo(px, py);
  p.lineTo(x + trunk, crownBottom);
  p.lineTo(x + trunk, baseY + 2);
  p.lineTo(x - trunk, baseY + 2);
  p.lineTo(x - trunk, crownBottom);
  for (let i = left.length - 1; i >= 0; i--) p.lineTo(left[i][0], left[i][1]);
  p.closePath();
  return p;
}

function geometry(w, h, state) {
  const horizon = h * 0.62;
  const sunR = clamp(Math.min(w, h) * 0.042, 22, 64);
  const sunX = w * state.sun.xf;
  const sunY = horizon - state.sun.rise * (horizon + h * 0.3);
  const moonX = w * state.moon.xf;
  const moonY = h * state.moon.yf;
  // How strongly the low sun paints the scene (long reflections, warm rims).
  const sunLow = state.sun.visible ? clamp(1 - state.sun.rise * 1.6, 0, 1) * (1 - (state.sun.dim || 0)) : 0;
  const daylight = state.sun.visible ? clamp(state.sun.rise * 1.4, 0, 1) : 0;
  const moonLight = state.moon.visible * (0.25 + 0.75 * state.moon.lit);
  // Rim lighting comes from the sun by day and the moon by night.
  const lightX = state.sun.visible || moonLight < 0.15 ? sunX : moonX;
  return {
    w, h, horizon, sunR, sunX, sunY, moonX, moonY, sunLow, daylight, moonLight, lightX,
    moonR: sunR * 0.8,
    shoreY: horizon + h * 0.035,
    valleys: [w * 0.215, w * 0.785], // where the sun rises and sets
  };
}

// ---------------------------------------------------------------- sky

function drawSky(ctx, G, P, state, rand) {
  const { w, h, horizon, sunX, sunY, sunR } = G;

  const sky = ctx.createLinearGradient(0, 0, 0, horizon);
  [0, 0.22, 0.45, 0.66, 0.82, 0.93, 1].forEach((stop, i) => sky.addColorStop(stop, P.sky[i]));
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, w, h);

  // Stars: a full field at night, just the first few at dusk and dawn.
  if (P.stars > 0.01) {
    const count = Math.round((w * h) / 2600);
    for (let i = 0; i < count; i++) {
      // Draw every random number up front so stars stay put as the sky darkens.
      const y = Math.pow(rand(), 1.4) * horizon * 0.85;
      const x = rand() * w;
      const bright = rand();
      const tint = rand();
      const fade = 1 - y / (horizon * 0.85);
      // Fainter stars only show once it's properly dark.
      const a = fade * (0.2 + bright * 0.8) * clamp(P.stars * 1.6 - (1 - bright) * 0.8, 0, 1);
      if (a < 0.02) continue;
      ctx.globalAlpha = a;
      ctx.fillStyle = tint < 0.12 ? '#ffe2c4' : tint < 0.28 ? '#cfe0ff' : '#ffffff';
      ctx.beginPath();
      ctx.arc(x, y, 0.35 + bright * bright * 1.15, 0, TAU);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  // Wide glow around the sun (or where it just set / is about to rise).
  const gx = sunX, gy = clamp(sunY, -h * 0.25, horizon);
  const glow = ctx.createRadialGradient(gx, gy, 0, gx, gy, h * 0.8);
  glow.addColorStop(0, rgba(P.glow));
  glow.addColorStop(0.25, rgba(P.glow, 0.4));
  glow.addColorStop(1, rgba(P.glow, 0));
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, w, h);

  // Bright band along the horizon.
  ctx.save();
  ctx.translate(clamp(sunX, w * 0.3, w * 0.7), horizon - h * 0.02);
  ctx.scale(1, 0.16);
  const band = ctx.createRadialGradient(0, 0, 0, 0, 0, w * 0.75);
  band.addColorStop(0, rgba(P.band));
  band.addColorStop(1, rgba(P.band, 0));
  ctx.fillStyle = band;
  ctx.fillRect(-w, -h * 4, w * 2, h * 8);
  ctx.restore();

  // The sun itself, when it's on screen.
  const sunShow = clamp(1 - (state.sun.dim || 0) * 1.25, 0, 1); // hidden behind thick cloud
  if (state.sun.visible && sunShow > 0.02 && sunY + sunR > -sunR * 3 && sunY - sunR < horizon) {
    ctx.globalAlpha = sunShow;
    const corona = ctx.createRadialGradient(sunX, sunY, sunR * 0.8, sunX, sunY, sunR * 3.4);
    corona.addColorStop(0, 'rgba(255, 240, 200, 0.7)');
    corona.addColorStop(1, 'rgba(255, 220, 160, 0)');
    ctx.fillStyle = corona;
    ctx.fillRect(sunX - sunR * 4, sunY - sunR * 4, sunR * 8, sunR * 8);
    const disc = ctx.createRadialGradient(sunX, sunY - sunR * 0.2, 0, sunX, sunY, sunR);
    disc.addColorStop(0, P.sunCore);
    disc.addColorStop(0.55, P.sunCore);
    disc.addColorStop(1, P.sunEdge);
    ctx.fillStyle = disc;
    ctx.beginPath();
    ctx.arc(sunX, sunY, sunR, 0, TAU);
    ctx.fill();
    ctx.globalAlpha = 1;
  }

  if (state.moon.visible > 0.01) drawMoon(ctx, G, P, state);
}

// The moon, drawn in tonight's real phase.
function drawMoon(ctx, G, P, state) {
  const { moonX: x, moonY: y, moonR: r } = G;
  const { phase, lit, visible } = state.moon;

  const halo = ctx.createRadialGradient(x, y, r, x, y, r * 7);
  halo.addColorStop(0, rgba([...P.glint, 0.28 * (0.3 + lit * 0.7)], visible));
  halo.addColorStop(1, rgba([...P.glint, 0]));
  ctx.fillStyle = halo;
  ctx.fillRect(x - r * 8, y - r * 8, r * 16, r * 16);

  ctx.save();
  ctx.globalAlpha = visible;
  // Faint earthshine on the dark part.
  ctx.fillStyle = 'rgba(190, 200, 230, 0.12)';
  ctx.beginPath();
  ctx.arc(x, y, r, 0, TAU);
  ctx.fill();

  // Lit part: a half disc plus or minus an ellipse for the terminator.
  // Draw it as if waxing (lit on the right), mirror it when waning.
  const waxing = phase < 0.5;
  const k = Math.cos(TAU * phase); // 1 = new, -1 = full
  ctx.translate(x, y);
  if (!waxing) ctx.scale(-1, 1);
  const shape = new Path2D();
  shape.arc(0, 0, r, -Math.PI / 2, Math.PI / 2, false);
  shape.ellipse(0, 0, Math.max(0.01, r * Math.abs(k)), r, 0, Math.PI / 2, -Math.PI / 2, k > 0);
  const face = ctx.createRadialGradient(-r * 0.3, -r * 0.3, 0, 0, 0, r);
  face.addColorStop(0, '#fbf8ee');
  face.addColorStop(1, '#d9d6ca');
  ctx.fillStyle = face;
  ctx.fill(shape);
  // A few soft "seas" for texture.
  ctx.save();
  ctx.clip(shape);
  ctx.fillStyle = 'rgba(140, 140, 150, 0.16)';
  for (const [cx, cy, cr] of [[-0.25, -0.2, 0.28], [0.2, 0.15, 0.2], [0.05, -0.38, 0.14], [-0.1, 0.35, 0.16]]) {
    ctx.beginPath();
    ctx.arc(cx * r, cy * r, cr * r, 0, TAU);
    ctx.fill();
  }
  ctx.restore();
  ctx.restore();
}

// Long, thin clouds. At dawn and dusk they're lit from below; by day from above.
function drawClouds(ctx, G, P, rand, width, weather) {
  const { w, h, horizon, lightX } = G;
  const cover = weather ? clamp(weather.cloud, 0, 1) : null;

  // Under heavy cloud, a soft grey deck fills the upper sky first.
  if (cover > 0.55) {
    const deck = rng(SEED + 9);
    const strength = (cover - 0.55) / 0.45;
    ctx.filter = `blur(${Math.round(h * 0.05)}px)`;
    for (let i = 0; i < 9; i++) {
      ctx.fillStyle = rgba(P.cloudBody, 0.75 * strength);
      ctx.beginPath();
      ctx.ellipse(deck() * width, lerp(-h * 0.05, horizon * 0.55, deck()), lerp(w * 0.25, w * 0.5, deck()), lerp(h * 0.08, h * 0.17, deck()), 0, 0, TAU);
      ctx.fill();
    }
  }

  const amount = cover == null ? 1 : lerp(0.3, 2, cover); // fewer on clear days, many more when cloudy
  const count = Math.round((14 + (width / 1600) * 6) * amount);
  for (let i = 0; i < count; i++) {
    const low = Math.pow(rand(), 0.8);
    const y = lerp(h * 0.08, horizon - h * 0.13, low);
    const len = lerp(w * 0.1, w * 0.42, rand());
    const x = rand() * width - len * 0.2;
    const thick = lerp(3, 15, rand()) * (0.5 + low);
    const nearLight = 1 - clamp(Math.abs(x + len / 2 - lightX) / (w * 0.6), 0, 1);
    const litStrength = (0.45 + 0.55 * nearLight) * (0.6 + 0.4 * low);

    const puffs = 5 + Math.floor(rand() * 6);
    for (let j = 0; j < puffs; j++) {
      const px = x + (len * j) / puffs + rand() * len * 0.08;
      const pw = (len / puffs) * 1.7 * (0.7 + rand() * 0.6);
      const ph = thick * (0.6 + rand() * 0.7);
      const py = y + (rand() - 0.5) * thick * 0.6;
      ctx.filter = `blur(${thick * 0.55}px)`;
      ctx.fillStyle = rgba(P.cloudBody);
      ctx.beginPath();
      ctx.ellipse(px, py, pw / 2, ph / 2, 0, 0, TAU);
      ctx.fill();
      ctx.filter = `blur(${thick * 0.22}px)`;
      ctx.fillStyle = rgba(P.cloudLit, litStrength);
      ctx.beginPath();
      ctx.ellipse(px, py + ph * P.litOffset, pw * 0.44, ph * 0.18, 0, 0, TAU);
      ctx.fill();
    }
  }
  ctx.filter = 'none';
}

// ---------------------------------------------------------------- far: mountains + lake

function drawFar(ctx, G, P, rand) {
  const { w, h, horizon, sunX, sunR, shoreY, valleys, lightX, sunLow, daylight, moonLight, moonX, moonR } = G;
  const dip = (x, width) => Math.max(...valleys.map((v) => Math.exp(-(((x - v) / width) ** 2))));

  const shapes = [
    { base: horizon - h * 0.115, amp: h * 0.11, rough: 0.56, valley: h * 0.06, rim: 1 },
    { base: horizon - h * 0.068, amp: h * 0.08, rough: 0.58, valley: h * 0.04, rim: 0.75 },
    { base: horizon - h * 0.028, amp: h * 0.05, rough: 0.62, valley: h * 0.015, rim: 0.5 },
  ];

  shapes.forEach((r, i) => {
    const line = ridge(rand, r.rough);
    const yAt = (x) => {
      const calm = 1 - 0.75 * dip(x, w * 0.1); // keep the ridge low where the sun sits
      return r.base - sample(line, x / w) * r.amp * 0.5 * calm + r.valley * dip(x, w * 0.13);
    };

    const path = new Path2D();
    path.moveTo(-4, yAt(0));
    for (let x = 0; x <= w + 4; x += 3) path.lineTo(x, yAt(x));
    path.lineTo(w + 4, shoreY + 4);
    path.lineTo(-4, shoreY + 4);
    path.closePath();

    const fill = ctx.createLinearGradient(0, r.base - r.amp / 2, 0, shoreY);
    fill.addColorStop(0, P.ranges[i][0]);
    fill.addColorStop(1, P.ranges[i][1]);
    ctx.fillStyle = fill;
    ctx.fill(path);

    const rimLine = new Path2D();
    rimLine.moveTo(0, yAt(0));
    for (let x = 0; x <= w; x += 3) rimLine.lineTo(x, yAt(x));
    const rim = ctx.createLinearGradient(lightX - w * 0.45, 0, lightX + w * 0.45, 0);
    rim.addColorStop(0, rgba(P.rim, 0));
    rim.addColorStop(0.5, rgba(P.rim, r.rim));
    rim.addColorStop(1, rgba(P.rim, 0));
    ctx.strokeStyle = rim;
    ctx.lineWidth = 1.3;
    ctx.stroke(rimLine);

    // Winter: snow on the higher parts of the two far ridges.
    if (P.snow && i < 2) {
      const snowLine = r.base - r.amp * 0.12; // only peaks above this get snow
      const cap = new Path2D();
      cap.moveTo(-4, yAt(0));
      for (let x = 0; x <= w + 4; x += 3) cap.lineTo(x, yAt(x));
      for (let x = w + 4; x >= -4; x -= 3) { const y = yAt(x); cap.lineTo(x, y + Math.max(0, snowLine - y) * 0.6 + 0.5); }
      cap.closePath();
      const sg = ctx.createLinearGradient(0, r.base - r.amp, 0, snowLine);
      sg.addColorStop(0, rgba(P.snow, i ? 0.7 : 0.85));
      sg.addColorStop(1, rgba(P.snow, 0.35));
      ctx.fillStyle = sg;
      ctx.fill(cap);
    }

    const fog = ctx.createLinearGradient(0, r.base, 0, shoreY);
    fog.addColorStop(0, rgba(P.fog, 0));
    fog.addColorStop(1, rgba(P.fog));
    ctx.fillStyle = fog;
    ctx.fillRect(0, r.base, w, shoreY - r.base);
  });

  // Lake: the sky reflected, darkening toward you.
  const water = ctx.createLinearGradient(0, shoreY, 0, h);
  [0, 0.12, 0.35, 1].forEach((stop, i) => water.addColorStop(stop, P.water[i]));
  ctx.fillStyle = water;
  ctx.fillRect(0, shoreY, w, h - shoreY);

  // Far shore treeline and its reflection.
  const trees = [];
  for (let x = -6; x < w + 6; x += 2.5 + rand() * 4) {
    const grove = 0.55 + 0.45 * Math.sin(x * 0.011 + 1.3) * Math.sin(x * 0.0037);
    trees.push([x, h * (0.01 + rand() * 0.018 + Math.max(0, grove) * 0.02)]);
  }
  ctx.fillStyle = P.shore;
  for (const [x, th] of trees) ctx.fill(pinePath(x, shoreY, th, rand, { tierPx: 3 }));
  ctx.fillRect(0, shoreY - 1, w, 3);
  if (P.leaf || P.blossom) {
    const r3 = rng(SEED + 11);
    for (const [x, th] of trees) {
      if (r3() > (P.leaf ? 0.4 : 0.12)) continue;
      const c = P.leaf ? P.leaf[Math.floor(r3() * 3)] : P.blossom;
      ctx.fillStyle = blendRgba(P.shore, c, P.leaf ? 0.55 : 0.5);
      ctx.beginPath();
      ctx.ellipse(x, shoreY - th * 0.4, th * (P.leaf ? 0.32 : 0.22), th * (P.leaf ? 0.45 : 0.3), 0, 0, TAU);
      ctx.fill();
    }
  }

  ctx.save();
  ctx.translate(0, shoreY * 2);
  ctx.scale(1, -1);
  ctx.globalAlpha = 0.45;
  ctx.filter = 'blur(1.2px)';
  ctx.fillStyle = P.shore;
  for (const [x, th] of trees) ctx.fill(pinePath(x, shoreY, th * 0.9, rand, { tierPx: 3 }));
  ctx.restore();
  ctx.filter = 'none';

  drawWaterLight(ctx, G, P, shoreY);

  // Fine ripples across the water.
  for (let i = 0; i < 260; i++) {
    const t = rand();
    const y = shoreY + 3 + t * (h - shoreY);
    ctx.fillStyle = rgba([...P.glint, lerp(0.16, 0.04, t)]);
    ctx.fillRect(rand() * w, y, 8 + rand() * 70 * (0.5 + t), 0.8);
  }

  // Mist lying on the water.
  const mist = ctx.createLinearGradient(0, shoreY - h * 0.02, 0, shoreY + h * 0.05);
  mist.addColorStop(0, rgba(P.fog, 0));
  mist.addColorStop(0.4, rgba(P.fog, 0.95));
  mist.addColorStop(1, rgba(P.fog, 0));
  ctx.fillStyle = mist;
  ctx.fillRect(0, shoreY - h * 0.02, w, h * 0.07);
}

// A column of light on the water under a low sun or the moon, and a soft sheen at midday.
function drawWaterLight(ctx, G, P, shoreY) {
  const { w, h, sunX, sunR, sunLow, daylight, moonLight, moonX, moonR } = G;
  const column = (cx, strength, baseHalf, color, n) => {
    if (strength < 0.02) return;
    ctx.save();
    ctx.translate(cx, shoreY);
    ctx.scale(0.3, 1);
    const pool = ctx.createRadialGradient(0, 0, 0, 0, 0, (h - shoreY) * 0.9);
    pool.addColorStop(0, rgba([...color, 0.42 * strength]));
    pool.addColorStop(1, rgba([...color, 0]));
    ctx.fillStyle = pool;
    ctx.fillRect(-w, 0, w * 2, h);
    ctx.restore();
    const r2 = rng(SEED + 9);
    for (let i = 0; i < n; i++) {
      const t = Math.pow(r2(), 1.5);
      const y = shoreY + 2 + t * (h - shoreY) * 0.8;
      const half = lerp(baseHalf * 0.8, baseHalf * 3.4, t) * (0.35 + r2() * 0.8);
      ctx.fillStyle = rgba([...color, (1 - t) * (0.35 + r2() * 0.5) * strength]);
      ctx.fillRect(cx - half + (r2() - 0.5) * half * 0.4, y, half * 2, 0.8 + r2() * 1.8);
    }
  };
  column(sunX, sunLow, sunR, P.glint, 150);
  column(moonX, moonLight * 0.85, moonR * 0.7, P.glint, 110);

  // Midday: a broad, soft sheen instead of a column.
  if (daylight > 0.05) {
    const sheen = ctx.createLinearGradient(0, shoreY, 0, shoreY + h * 0.12);
    sheen.addColorStop(0, `rgba(255, 255, 255, ${0.22 * daylight})`);
    sheen.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = sheen;
    ctx.fillRect(0, shoreY, w, h * 0.12);
  }

}

// ---------------------------------------------------------------- near: forest

function drawNear(ctx, G, P, rand) {
  const { w, h, shoreY, lightX } = G;

  const rows = [
    { lift: 0.045, color: P.banks[0], tall: 0.14, short: 0.04 },
    { lift: 0.015, color: P.banks[1], tall: 0.2, short: 0.055 },
  ];
  for (const row of rows) {
    for (const side of [-1, 1]) {
      const span = w * (side < 0 ? 0.42 : 0.36);
      const edgeY = (x) => {
        const d = side < 0 ? x / span : (w - x) / span;
        return shoreY - h * row.lift + Math.pow(clamp(d, 0, 1.2), 1.7) * (h - shoreY + h * row.lift + 20);
      };
      ctx.fillStyle = row.color;
      const ground = new Path2D();
      ground.moveTo(side < 0 ? -4 : w + 4, h + 4);
      for (let i = 0; i <= 60; i++) {
        const x = side < 0 ? (span * 1.2 * i) / 60 : w - (span * 1.2 * i) / 60;
        ground.lineTo(x, edgeY(x));
      }
      ground.lineTo(side < 0 ? span * 1.2 : w - span * 1.2, h + 4);
      ground.closePath();
      ctx.fill(ground);

      let d = 0;
      while (d < 1.05) {
        const x = side < 0 ? d * span : w - d * span;
        const th = h * lerp(row.tall, row.short, d) * (0.6 + rand() * 0.7);
        const base = edgeY(x) + h * 0.01;
        const roll = rand();
        if ((P.leaf && roll < 0.35) || (P.blossom && roll < 0.18)) {
          // A broadleaf tree: a trunk and a rounded crown in the season's colors.
          const c = P.leaf ? P.leaf[Math.floor(rand() * 3)] : P.blossom;
          ctx.fillRect(x - 1, base - th * 0.45, 2, th * 0.45);
          const crown = P.leaf ? 1 : 0.7; // blossom trees are smaller and paler
          for (let k = 0; k < 4; k++) {
            ctx.fillStyle = blendRgba(row.color, c, P.leaf ? 0.5 : 0.62 + rand() * 0.15);
            ctx.beginPath();
            ctx.arc(x + (rand() - 0.5) * th * 0.3 * crown, base - th * (0.5 + rand() * 0.2), th * (0.12 + rand() * 0.08) * crown, 0, TAU);
            ctx.fill();
          }
          ctx.fillStyle = row.color;
        } else {
          const tree = pinePath(x, base, th, rand, { tierPx: 5 });
          if (P.snow) { ctx.save(); ctx.translate(0, -1.2); ctx.fillStyle = rgba(P.snow, 0.55); ctx.fill(tree); ctx.restore(); ctx.fillStyle = row.color; }
          ctx.fill(tree);
        }
        d += (th * (0.1 + rand() * 0.14)) / span;
      }
    }
    const haze = ctx.createLinearGradient(0, shoreY - h * 0.08, 0, h);
    haze.addColorStop(0, rgba(P.haze, 0));
    haze.addColorStop(0.3, rgba(P.haze));
    haze.addColorStop(1, rgba(P.haze, 0));
    ctx.fillStyle = haze;
    ctx.fillRect(0, shoreY - h * 0.08, w, h);
  }

  // Tall pines framing the edges, rimmed with light on the side facing the sun or moon.
  const giants = [
    [-0.015, 0.62, 0.36], [0.045, 0.82, 0.3], [0.1, 0.5, 0.32], [0.15, 0.3, 0.3],
    [0.86, 0.34, 0.3], [0.915, 0.66, 0.32], [0.985, 0.78, 0.3],
  ];
  for (const [fx, fh, fw] of giants) {
    const x = fx * w;
    const th = fh * h * (0.92 + rand() * 0.16);
    const tree = pinePath(x, h + 6, th, rand, { width: fw, tierPx: 16 });
    ctx.save();
    ctx.translate(Math.sign(lightX - x) * 1.4, -0.5);
    ctx.fillStyle = rgba(P.rim, 0.6);
    ctx.fill(tree);
    ctx.restore();
    if (P.snow) { // snow resting on each tier of the big pines
      ctx.save();
      ctx.translate(0, -2.2);
      ctx.fillStyle = rgba(P.snow, 0.8);
      ctx.fill(tree);
      ctx.restore();
    }
    ctx.fillStyle = P.giant;
    ctx.fill(tree);
  }

  // Meadow along the bottom edge with grass blades.
  const meadowY = (x) => h - h * 0.045 - Math.sin(x * 0.004) * h * 0.012 - Math.sin(x * 0.013 + 1) * h * 0.006;
  ctx.fillStyle = P.meadow;
  ctx.beginPath();
  ctx.moveTo(-4, h + 4);
  for (let x = -4; x <= w + 4; x += 6) ctx.lineTo(x, meadowY(x));
  ctx.lineTo(w + 4, h + 4);
  ctx.fill();
  ctx.strokeStyle = P.meadow;
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  for (let x = 0; x < w; x += 2 + rand() * 3) {
    const y = meadowY(x) + 2;
    const bh = 4 + rand() * rand() * 22;
    const lean = (rand() - 0.5) * 8;
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(x + lean * 0.3, y - bh * 0.6, x + lean, y - bh);
  }
  ctx.stroke();
}

// ---------------------------------------------------------------- coast

// The sea runs to the horizon; a low island sits far off on the left, away
// from where the sun rises and sets.
function drawCoastFar(ctx, G, P, rand) {
  const { w, h, horizon, lightX } = G;
  const seaY = horizon;

  const islands = [
    { from: 0.0, to: 0.16, top: h * 0.045, i: 0 },
    { from: 0.05, to: 0.13, top: h * 0.028, i: 1 },
    { from: 0.9, to: 1.04, top: h * 0.02, i: 1 },
  ];
  for (const isl of islands) {
    const line = ridge(rand, 0.5);
    const x0 = isl.from * w, x1 = isl.to * w;
    const yAt = (x) => {
      const t = clamp((x - x0) / (x1 - x0), 0, 1);
      return seaY - Math.sin(Math.PI * t) ** 0.6 * isl.top * (0.75 + 0.5 * sample(line, t));
    };
    const path = new Path2D();
    path.moveTo(x0, seaY + 1);
    for (let x = x0; x <= x1; x += 3) path.lineTo(x, yAt(x));
    path.lineTo(x1, seaY + 1);
    path.closePath();
    const fill = ctx.createLinearGradient(0, seaY - isl.top, 0, seaY);
    fill.addColorStop(0, P.ranges[isl.i][0]);
    fill.addColorStop(1, P.ranges[isl.i][1]);
    ctx.fillStyle = fill;
    ctx.fill(path);
    if (P.snow) { ctx.save(); ctx.clip(path); ctx.fillStyle = rgba(P.snow, 0.5); ctx.fillRect(x0, seaY - isl.top, x1 - x0, isl.top * 0.35); ctx.restore(); }
    const fog = ctx.createLinearGradient(0, seaY - isl.top, 0, seaY);
    fog.addColorStop(0, rgba(P.fog, 0.2));
    fog.addColorStop(1, rgba(P.fog));
    ctx.fillStyle = fog;
    ctx.fill(path);
  }

  // The sea: the sky's colors, deepening toward you.
  const sea = ctx.createLinearGradient(0, seaY, 0, h);
  [0, 0.1, 0.4, 1].forEach((stop, i) => sea.addColorStop(stop, P.water[i]));
  ctx.fillStyle = sea;
  ctx.fillRect(0, seaY, w, h - seaY);
  // A crisp, bright horizon line, lit toward the sun or moon.
  const edge = ctx.createLinearGradient(lightX - w * 0.5, 0, lightX + w * 0.5, 0);
  edge.addColorStop(0, rgba(P.rim, 0.15));
  edge.addColorStop(0.5, rgba(P.rim, 0.7));
  edge.addColorStop(1, rgba(P.rim, 0.15));
  ctx.fillStyle = edge;
  ctx.fillRect(0, seaY - 0.5, w, 1.2);

  drawWaterLight(ctx, G, P, seaY);

  // Swells: long darker bands and bright crests, wider and further apart up close.
  for (let i = 0; i < 70; i++) {
    const t = Math.pow(i / 70, 1.6);
    const y = seaY + 4 + t * (h - seaY);
    ctx.fillStyle = rgba([0, 0, 0, lerp(0.05, 0.12, t)]);
    ctx.fillRect(0, y, w, 1 + t * 5);
  }
  for (let i = 0; i < 420; i++) {
    const t = Math.pow(rand(), 1.3);
    const y = seaY + 2 + t * (h - seaY);
    ctx.fillStyle = rgba([...P.glint, lerp(0.22, 0.06, t)]);
    ctx.fillRect(rand() * w, y, 6 + rand() * 90 * (0.3 + t), 0.6 + t * 1.4);
  }
  const mist = ctx.createLinearGradient(0, seaY - h * 0.03, 0, seaY + h * 0.04);
  mist.addColorStop(0, rgba(P.fog, 0));
  mist.addColorStop(0.5, rgba(P.fog, 0.7));
  mist.addColorStop(1, rgba(P.fog, 0));
  ctx.fillStyle = mist;
  ctx.fillRect(0, seaY - h * 0.03, w, h * 0.07);
}

// Cliffs on both sides, a lighthouse on the right headland, dune grass below.
function drawCoastNear(ctx, G, P, rand) {
  const { w, h, horizon, lightX } = G;
  const grass = (yAt, x0, x1, color, tall = 18) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    for (let x = x0; x < x1; x += 2 + rand() * 3) {
      const y = yAt(x) + 1.5;
      const bh = 3 + rand() * rand() * tall;
      const lean = (rand() - 0.3) * 7;
      ctx.moveTo(x, y);
      ctx.quadraticCurveTo(x + lean * 0.3, y - bh * 0.6, x + lean, y - bh);
    }
    ctx.stroke();
  };

  // Left cliff: a high grassy top that drops steeply to the sea.
  const leftTop = (x) => horizon - h * 0.07 + (x / w) * h * 0.06 + Math.sin(x * 0.02) * h * 0.006;
  const edgeX = w * 0.27;
  const left = new Path2D();
  left.moveTo(-4, h + 4);
  left.lineTo(-4, leftTop(0));
  for (let x = 0; x <= edgeX; x += 4) left.lineTo(x, leftTop(x));
  // the cliff face, jagged as it falls
  const faceR = rng(SEED + 21);
  for (let k = 0; k <= 12; k++) left.lineTo(edgeX + k * w * 0.004 + (faceR() - 0.5) * 6, leftTop(edgeX) + (k / 12) * (h * 0.2));
  left.lineTo(edgeX + w * 0.08, h + 4);
  left.closePath();
  const face = ctx.createLinearGradient(0, horizon, edgeX, horizon);
  face.addColorStop(0, P.banks[1]);
  face.addColorStop(1, P.banks[0]);
  ctx.fillStyle = face;
  ctx.fill(left);
  ctx.strokeStyle = rgba(P.rim, lightX < w / 2 ? 0.5 : 0.2);
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  for (let x = 0; x <= edgeX; x += 4) x ? ctx.lineTo(x, leftTop(x)) : ctx.moveTo(x, leftTop(x));
  ctx.stroke();
  grass(leftTop, 0, edgeX, P.meadow, 12);
  // Surf where the cliff meets the sea.
  const foamY = leftTop(edgeX) + h * 0.2;
  ctx.save();
  ctx.translate(edgeX + w * 0.04, foamY);
  ctx.scale(1, 0.18); // a flat oval of white water
  const foam = ctx.createRadialGradient(0, 0, 0, 0, 0, w * 0.07);
  foam.addColorStop(0, rgba([...P.glint, 0.28]));
  foam.addColorStop(1, rgba([...P.glint, 0]));
  ctx.fillStyle = foam;
  ctx.fillRect(-w * 0.08, -w * 0.08, w * 0.16, w * 0.16);
  ctx.restore();

  // Right headland with the lighthouse.
  const rightTop = (x) => horizon + h * 0.03 - ((x - w * 0.8) / (w * 0.2)) * h * 0.035 + Math.sin(x * 0.03) * h * 0.004;
  const right = new Path2D();
  right.moveTo(w * 0.78, h + 4);
  right.lineTo(w * 0.79, rightTop(w * 0.8) + h * 0.06);
  for (let x = w * 0.8; x <= w + 4; x += 4) right.lineTo(x, rightTop(x));
  right.lineTo(w + 4, h + 4);
  right.closePath();
  ctx.fillStyle = P.banks[1];
  ctx.fill(right);
  grass(rightTop, w * 0.8, w, P.meadow, 10);

  const lx = w * 0.9, ly = rightTop(lx), th = h * 0.15, bw = th * 0.13;
  const tower = new Path2D();
  tower.moveTo(lx - bw, ly + 2);
  tower.lineTo(lx - bw * 0.62, ly - th);
  tower.lineTo(lx + bw * 0.62, ly - th);
  tower.lineTo(lx + bw, ly + 2);
  tower.closePath();
  ctx.fillStyle = P.giant;
  ctx.fill(tower);
  // Painted bands, catching the light like everything else.
  ctx.save();
  ctx.clip(tower);
  ctx.fillStyle = rgba(P.rim, 0.35);
  for (let k = 1; k < 4; k++) ctx.fillRect(lx - bw, ly - th * (k / 4) - th * 0.05, bw * 2, th * 0.08);
  ctx.restore();
  // Lamp room and roof.
  ctx.fillStyle = P.giant;
  ctx.fillRect(lx - bw * 0.85, ly - th - 2, bw * 1.7, 3);
  ctx.fillRect(lx - bw * 0.45, ly - th - bw * 0.9, bw * 0.9, bw * 0.9);
  ctx.beginPath();
  ctx.moveTo(lx - bw * 0.6, ly - th - bw * 0.9);
  ctx.lineTo(lx, ly - th - bw * 1.6);
  ctx.lineTo(lx + bw * 0.6, ly - th - bw * 0.9);
  ctx.fill();
  G.lamp = { x: lx, y: ly - th - bw * 0.45, r: bw * 0.35 };

  // Dunes along the bottom.
  const duneY = (x) => h - h * 0.05 - Math.sin(x * 0.0035 + 0.6) * h * 0.016 - Math.sin(x * 0.011) * h * 0.006;
  ctx.fillStyle = P.meadow;
  ctx.beginPath();
  ctx.moveTo(-4, h + 4);
  for (let x = -4; x <= w + 4; x += 6) ctx.lineTo(x, duneY(x));
  ctx.lineTo(w + 4, h + 4);
  ctx.fill();
  grass(duneY, 0, w, P.meadow, 26);
}

const ENVIRONMENTS = {
  lake: { far: drawFar, near: drawNear, fireflies: 1 },
  coast: { far: drawCoastFar, near: drawCoastNear, fireflies: 0 },
};
export const PLACES = { lake: 'Forest lake', coast: 'Coast' };

// ---------------------------------------------------------------- life: fireflies + birds

function makeGlowSprite() {
  const c = document.createElement('canvas');
  c.width = c.height = 32;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(16, 16, 0, 16, 16, 16);
  grad.addColorStop(0, 'rgba(255, 248, 200, 1)');
  grad.addColorStop(0.15, 'rgba(255, 220, 130, 0.9)');
  grad.addColorStop(0.45, 'rgba(255, 190, 90, 0.25)');
  grad.addColorStop(1, 'rgba(255, 170, 80, 0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 32, 32);
  return c;
}

function makeGrain() {
  const c = document.createElement('canvas');
  c.width = c.height = 140;
  const g = c.getContext('2d');
  const img = g.createImageData(140, 140);
  for (let i = 0; i < img.data.length; i += 4) {
    const v = Math.random() * 255;
    img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
    img.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  return c.toDataURL();
}

// ---------------------------------------------------------------- mount

// mode: 'auto' follows the clock; 'dawn' | 'day' | 'sunset' | 'night' pin one look.
// onState(state) is called after each repaint (used to theme the page).
// now() supplies the time, so a page can preview other times of day.
export function mountScene(container, { parallax = true, life = true, mode = 'auto', weather = null, place = 'lake', season = 'auto', southern = false, onState, now = () => new Date() } = {}) {
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const animate = !reduceMotion;
  container.classList.add('scene');

  const layer = (name, depth, dprCap) => {
    const el = document.createElement('div');
    el.className = `scene-layer scene-${name}`;
    el.style.inset = `-${PAD}px`;
    const canvas = document.createElement('canvas');
    el.append(canvas);
    container.append(el);
    return { el, canvas, ctx: canvas.getContext('2d'), depth, dprCap };
  };

  const L = {
    sky: layer('sky', 3, 1.5),
    clouds: layer('clouds', 5, 1),
    far: layer('far', 8, 2),
    near: layer('near', 16, 2),
    life: layer('life', 20, 1.5),
  };

  const grain = document.createElement('div');
  grain.className = 'scene-grain';
  grain.style.backgroundImage = `url(${makeGrain()})`;
  const vignette = document.createElement('div');
  vignette.className = 'scene-vignette';
  container.append(grain, vignette);

  const glow = makeGlowSprite();
  let G, P, state, flies = [], birds = [], drops = [], leaves = [], ripples = [], flash = null, painted = 0;
  const seasonNow = () => (season === 'auto' ? seasonOf(now(), southern) : season);

  function size(l, w, h) {
    const d = Math.min(devicePixelRatio || 1, l.dprCap);
    l.canvas.width = Math.round(w * d);
    l.canvas.height = Math.round(h * d);
    l.canvas.style.width = `${w}px`;
    l.canvas.style.height = `${h}px`;
    l.ctx.setTransform(d, 0, 0, d, 0, 0);
    l.w = w;
    l.h = h;
  }

  function render() {
    state = skyState(mode, now(), weather, seasonNow());
    const env = ENVIRONMENTS[place] || ENVIRONMENTS.lake;
    P = state.palette;
    const w = Math.max(320, container.clientWidth) + PAD * 2;
    const h = Math.max(240, container.clientHeight) + PAD * 2;
    G = geometry(w, h, state);
    for (const key of ['sky', 'far', 'near', 'life']) size(L[key], w, h);
    const cloudW = animate ? w * 1.4 : w;
    size(L.clouds, cloudW, h);

    drawSky(L.sky.ctx, G, P, state, rng(SEED));
    drawClouds(L.clouds.ctx, G, P, rng(SEED + 1), cloudW, state.weather);
    env.far(L.far.ctx, G, P, rng(SEED + 2));
    env.near(L.near.ctx, G, P, rng(SEED + 3));

    const r = rng(SEED + 4);
    const count = life ? Math.round(clamp((w * h) / 42000, 10, 48) * P.fireflies * env.fireflies) : 0;
    flies = Array.from({ length: count }, () => ({
      x: r() * w,
      y: lerp(G.horizon + h * 0.04, h * 0.98, Math.pow(r(), 0.7)),
      size: 7 + r() * 9,
      phase: r() * TAU,
      speed: 0.4 + r() * 0.8,
      drift: r() * TAU,
    }));
    // Rain and snow: each drop has a fixed spot and depth; its fall is worked out
    // from the time, so nothing needs to be stored per frame.
    const wx = state.weather;
    drops = [];
    ripples = [];
    if (life && wx && ['drizzle', 'rain', 'storm', 'snow'].includes(wx.kind)) {
      const perPx = wx.kind === 'snow' ? 1 / 5200 : wx.kind === 'drizzle' ? 1 / 6500 : 1 / 3000;
      const n = Math.round(w * h * perPx * (0.35 + 0.65 * wx.intensity));
      const d = rng(SEED + 5);
      for (let i = 0; i < n; i++) drops.push({ x: d() * w, y: d() * h, z: 0.35 + d() * 0.65, seed: d() * TAU });
    }
    // Autumn: a few leaves drifting down (not while it rains or snows).
    leaves = [];
    if (life && P.leaf && !drops.length) {
      const d = rng(SEED + 6);
      const n = Math.round(clamp((w * h) / 60000, 6, 22));
      for (let i = 0; i < n; i++) leaves.push({ x: d() * w, y: d() * h, z: 0.4 + d() * 0.6, seed: d() * TAU, c: P.leaf[i % 3] });
    }
    if (!animate) drawLife(1234);
    painted = Date.now();
    container.dataset.phase = state.phase;
    container.dataset.season = P.season;
    container.dataset.place = place;
    onState?.(state);
  }

  function spawnFlock(now) {
    nextFlock = now + 22000 + Math.random() * 30000;
    if (!life || Math.random() > P.birds) return;
    const { h } = G;
    const n = 5 + Math.floor(Math.random() * 5);
    birds.push({
      start: now, y: h * (0.16 + Math.random() * 0.2), speed: 0.028 + Math.random() * 0.018,
      dir: Math.random() < 0.7 ? 1 : -1,
      members: Array.from({ length: n }, (_, i) => ({
        dx: -Math.ceil(i / 2) * (16 + Math.random() * 8),
        dy: (i % 2 ? -1 : 1) * Math.ceil(i / 2) * (7 + Math.random() * 5),
        size: 4 + Math.random() * 2.5,
        flap: Math.random() * TAU,
      })),
      done: false,
    });
  }

  function drawWeather(ctx, now) {
    const wx = state.weather;
    if (!drops.length) return;
    const { w, h } = G;
    const t = now / 1000;
    // Brighter drops by day, faint silver at night.
    const light = 0.35 + 0.65 * Math.max(G.daylight, G.moonLight * 0.5);

    if (wx.kind === 'snow') {
      ctx.fillStyle = `rgba(245, 248, 255, ${(0.45 + 0.4 * light).toFixed(3)})`;
      ctx.beginPath();
      for (const f of drops) {
        const fall = (f.y + t * (22 + 46 * f.z)) % (h + 10);
        const x = (((f.x + Math.sin(t * 0.7 + f.seed) * 14 * f.z + t * wx.wind * 30 * f.z) % w) + w) % w;
        const r = 0.7 + 2 * f.z * f.z;
        ctx.moveTo(x + r, fall - 5);
        ctx.arc(x, fall - 5, r, 0, TAU);
      }
      ctx.fill();
      return;
    }

    const slant = 0.06 + wx.wind * 0.45;
    const speed = wx.kind === 'drizzle' ? 420 : 820;
    ctx.lineCap = 'round';
    for (const near of [false, true]) { // two passes: faint far drops, brighter near ones
      ctx.strokeStyle = `rgba(214, 226, 242, ${((near ? 0.34 : 0.16) * light).toFixed(3)})`;
      ctx.lineWidth = near ? 1.2 : 0.8;
      ctx.beginPath();
      for (const d of drops) {
        if ((d.z > 0.7) !== near) continue;
        const len = (wx.kind === 'drizzle' ? 7 : 13) + 14 * d.z;
        const y = (d.y + t * speed * (0.6 + 0.6 * d.z)) % (h + len);
        const x = (((d.x + y * slant) % w) + w) % w;
        ctx.moveTo(x, y);
        ctx.lineTo(x - slant * len, y - len);
      }
      ctx.stroke();
    }

    // Rings where drops land on the lake.
    if (animate && Math.random() < 0.55 * wx.intensity + 0.1) {
      const y = lerp(G.shoreY + h * 0.02, h * 0.86, Math.random());
      const spread = 0.12 + ((y - G.horizon) / (h - G.horizon)) * 0.14;
      ripples.push({ x: w * (0.5 + (Math.random() * 2 - 1) * spread), y, start: now, size: 10 + Math.random() * 14 });
    }
    ctx.lineWidth = 1;
    for (const r of ripples) {
      const age = (now - r.start) / 1100;
      if (age > 1) continue;
      ctx.strokeStyle = `rgba(220, 232, 246, ${((1 - age) * 0.32 * light).toFixed(3)})`;
      ctx.beginPath();
      ctx.ellipse(r.x, r.y, age * r.size, age * r.size * 0.24, 0, 0, TAU);
      ctx.stroke();
    }
    ripples = ripples.filter((r) => now - r.start < 1100);

    // Thunderstorms: every so often the whole scene flickers white.
    if (wx.kind === 'storm' && animate) {
      if (!flash) flash = { start: -1e9, next: now + 2500 + Math.random() * 4000 };
      else if (now > flash.next) flash = { start: now, next: now + 7000 + Math.random() * 14000 };
      const e = now - flash.start;
      const a = e < 90 ? 0.32 : e < 160 ? 0.06 : e < 260 ? 0.22 * (1 - (e - 160) / 100) : 0;
      if (a > 0.003) {
        ctx.fillStyle = `rgba(236, 240, 255, ${a.toFixed(3)})`;
        ctx.fillRect(0, 0, w, h);
      }
    }
  }

  function drawLife(now) {
    const { ctx } = L.life;
    const { w } = G;
    ctx.clearRect(0, 0, L.life.w, L.life.h);
    drawWeather(ctx, now);

    const tl = now / 1000;
    for (const f of leaves) {
      const y = (f.y + tl * (14 + 20 * f.z)) % (G.h + 20) - 10;
      const x = (((f.x + Math.sin(tl * 0.6 + f.seed) * 40 * f.z + tl * 12 * f.z) % G.w) + G.w) % G.w;
      const spin = Math.sin(tl * 1.7 + f.seed * 3);
      ctx.fillStyle = rgba([...f.c, 0.85]);
      ctx.beginPath();
      ctx.ellipse(x, y, (2 + 3 * f.z) * Math.abs(spin) + 0.6, 1.4 + 1.6 * f.z, f.seed + tl * 0.8, 0, TAU);
      ctx.fill();
    }

    // The lighthouse after dark: a lamp that glows and a beam that sweeps.
    if (G.lamp && place === 'coast') {
      const dark = clamp(1 - G.daylight * 1.6, 0, 1) * (1 - (state.gloom || 0) * 0.3);
      if (dark > 0.05) {
        const { x, y, r } = G.lamp;
        const sweep = Math.sin(tl * 0.9); // -1 … 1: pointing left … right
        const pulse = 0.55 + 0.45 * Math.max(0, Math.cos(tl * 0.9)); // brightest pointing at you
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        const len = G.w * 0.55;
        const beam = ctx.createLinearGradient(x, y, x + sweep * len, y);
        beam.addColorStop(0, `rgba(255, 236, 180, ${(0.32 * dark).toFixed(3)})`);
        beam.addColorStop(1, 'rgba(255, 236, 180, 0)');
        ctx.fillStyle = beam;
        ctx.beginPath();
        ctx.moveTo(x, y - r * 0.6);
        ctx.lineTo(x + sweep * len, y - len * 0.09);
        ctx.lineTo(x + sweep * len, y + len * 0.05);
        ctx.lineTo(x, y + r * 0.6);
        ctx.fill();
        ctx.globalAlpha = dark * pulse;
        ctx.drawImage(glow, x - r * 7, y - r * 7, r * 14, r * 14);
        ctx.restore();
      }
    }

    const t = now / 1000;
    for (const f of flies) {
      const x = f.x + Math.sin(t * 0.25 * f.speed + f.drift) * 30;
      const y = f.y + Math.cos(t * 0.31 * f.speed + f.drift * 1.7) * 14;
      const blink = Math.max(0, Math.sin(t * f.speed * 1.4 + f.phase));
      ctx.globalAlpha = Math.pow(blink, 2.2) * 0.95;
      ctx.drawImage(glow, x - f.size, y - f.size, f.size * 2, f.size * 2);
    }
    ctx.globalAlpha = 1;

    ctx.strokeStyle = state.sun.visible && G.daylight > 0.3 ? 'rgba(30, 34, 48, 0.7)' : 'rgba(28, 14, 32, 0.85)';
    ctx.lineWidth = 1.4;
    ctx.lineCap = 'round';
    for (const flock of birds) {
      const travelled = (now - flock.start) * flock.speed;
      const lead = flock.dir > 0 ? -60 + travelled : w + 60 - travelled;
      if (travelled > w + 260) flock.done = true;
      for (const b of flock.members) {
        const x = lead + b.dx * flock.dir;
        const y = flock.y + b.dy + Math.sin(now / 900 + b.flap) * 3;
        const wing = Math.sin(now / 110 + b.flap);
        const s = b.size;
        ctx.beginPath();
        ctx.moveTo(x - s, y - wing * s * 0.6);
        ctx.quadraticCurveTo(x - s * 0.4, y - s * 0.15, x, y);
        ctx.quadraticCurveTo(x + s * 0.4, y - s * 0.15, x + s, y - wing * s * 0.6);
        ctx.stroke();
      }
    }
    birds = birds.filter((b) => !b.done);
  }

  // Mouse parallax, eased so it glides rather than snaps.
  let target = { x: 0, y: 0 }, current = { x: 0, y: 0 };
  const useParallax = parallax && animate;

  // Save battery: pause the animation after a while without mouse movement,
  // and pick it back up as soon as the mouse moves again.
  const IDLE_MS = 45000;
  let lastActivity = performance.now();
  let paused = false;
  const onMove = (e) => {
    target.x = (e.clientX / innerWidth) * 2 - 1;
    target.y = (e.clientY / innerHeight) * 2 - 1;
    lastActivity = performance.now();
    if (paused && !document.hidden) { paused = false; raf = requestAnimationFrame(frame); }
  };
  if (animate) addEventListener('pointermove', onMove, { passive: true });

  let raf, last = 0, nextFlock = performance.now() + 2500;
  function frame(now) {
    if (now - lastActivity > IDLE_MS) { paused = true; return; }
    raf = requestAnimationFrame(frame);
    if (now - last < 33) return; // ~30 fps is plenty for this
    last = now;
    if (useParallax) {
      current.x += (target.x - current.x) * 0.06;
      current.y += (target.y - current.y) * 0.06;
      for (const l of Object.values(L)) {
        l.el.style.transform = `translate3d(${(-current.x * l.depth).toFixed(2)}px, ${(-current.y * l.depth * 0.5).toFixed(2)}px, 0)`;
      }
    }
    if (life) {
      if (now > nextFlock) spawnFlock(now);
      drawLife(now);
    }
  }

  // Repaint every few minutes so the light keeps up with the clock.
  const REPAINT_MS = 4 * 60000;
  const repaintTimer = setInterval(() => {
    if (!document.hidden && mode === 'auto') render();
  }, REPAINT_MS);

  const onVisibility = () => {
    cancelAnimationFrame(raf);
    if (document.hidden) return;
    if (mode === 'auto' && Date.now() - painted > REPAINT_MS) render();
    if (animate) { lastActivity = performance.now(); paused = false; raf = requestAnimationFrame(frame); }
  };

  let resizeTimer;
  const onResize = () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(render, 150); };

  render();
  addEventListener('resize', onResize);
  document.addEventListener('visibilitychange', onVisibility);
  if (animate) {
    container.classList.add('scene-animated');
    raf = requestAnimationFrame(frame);
  }

  return {
    get state() { return state; },
    setMode(next) { mode = next; render(); },
    setPlace(next) { if (next !== place) { place = next; render(); } },
    setSeason(next, south = southern) { if (next !== season || south !== southern) { season = next; southern = south; render(); } },
    setWeather(next) {
      if (JSON.stringify(next) === JSON.stringify(weather)) return;
      weather = next;
      render();
    },
    destroy() {
      cancelAnimationFrame(raf);
      clearInterval(repaintTimer);
      removeEventListener('resize', onResize);
      removeEventListener('pointermove', onMove);
      document.removeEventListener('visibilitychange', onVisibility);
      container.replaceChildren();
    },
  };
}
