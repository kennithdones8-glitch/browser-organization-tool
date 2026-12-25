// Works out what the sky looks like right now: when the sun rises and sets,
// where it is, what phase the moon is in, and which colors to paint with.

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (t) => t * t * (3 - 2 * t);

// ---------------------------------------------------------------- sun & moon

// Rough sunrise/sunset in local clock hours, from the date alone.
// Assumes a mid latitude (~40°), which is close enough for most of the world,
// and uses your time zone to handle daylight saving and the southern hemisphere.
export function sunTimes(date = new Date()) {
  const start = new Date(date.getFullYear(), 0, 0);
  const day = Math.floor((date - start) / 86400000);
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
  const south = /^(Australia|Antarctica)\/|Pacific\/(Auckland|Chatham|Fiji)|America\/(Argentina|Sao_Paulo|Santiago|Montevideo|Asuncion|La_Paz|Lima)|Africa\/(Johannesburg|Maputo|Harare|Windhoek|Lusaka)|Indian\/(Mauritius|Reunion)/.test(tz);
  const season = Math.sin((2 * Math.PI * (day - 80)) / 365) * (south ? -1 : 1);
  const dayLength = 12 + 3 * season; // 9 h in midwinter, 15 h in midsummer

  const jan = new Date(date.getFullYear(), 0, 1).getTimezoneOffset();
  const jul = new Date(date.getFullYear(), 6, 1).getTimezoneOffset();
  const dst = date.getTimezoneOffset() < Math.max(jan, jul) ? 1 : 0;
  const noon = 12.1 + dst;

  return { rise: noon - dayLength / 2, set: noon + dayLength / 2 };
}

// Moon phase from 0 (new) through 0.5 (full) back to 1, from a known new moon.
export function moonPhase(date = new Date()) {
  const known = Date.UTC(2000, 0, 6, 18, 14);
  const cycle = 29.530588853 * 86400000;
  return (((date - known) % cycle) + cycle) % cycle / cycle;
}

function moonPath(hour, R, S) {
  const h = hour < R ? hour + 24 : hour;
  const t = clamp((h - S) / (R + 24 - S), 0, 1); // 0 at sunset … 1 at sunrise
  const arc = Math.sin(Math.PI * t);
  return { xf: lerp(0.2, 0.8, t), yf: lerp(0.34, 0.088, arc) };
}

// ---------------------------------------------------------------- palettes
// Each palette describes the whole scene at one moment of the day.
// Colors are blended between neighboring palettes as time passes.

const NIGHT = {
  sky: ['#04061a', '#080c2a', '#0f163c', '#16204a', '#1d2854', '#25315d', '#2e3a66'],
  glow: [150, 170, 255, 0.1], band: [110, 130, 210, 0.16], stars: 1,
  cloudBody: [16, 20, 44, 0.6], cloudLit: [150, 170, 225, 0.22], litOffset: 0.3,
  ranges: [['#1b2346', '#29335e'], ['#131936', '#1e274e'], ['#0c1028', '#161c3b']],
  rim: [190, 205, 255, 0.3], fog: [90, 110, 175, 0.16],
  water: ['#2a3460', '#1b2346', '#0f142e', '#060918'],
  shore: '#0a0d20', banks: ['#0d1127', '#070916'], giant: '#030409', meadow: '#030409',
  haze: [60, 70, 130, 0.08], glint: [205, 218, 255],
  sunCore: '#fffdf0', sunEdge: '#ffd890',
  fireflies: 1, birds: 0, glass: [14, 14, 34, 0.5],
};

const DAWN = {
  sky: ['#121840', '#26285a', '#463870', '#764a7e', '#ad5e7c', '#de8880', '#f3b694'],
  glow: [255, 170, 150, 0.3], band: [255, 200, 170, 0.5], stars: 0.35,
  cloudBody: [62, 50, 102, 0.5], cloudLit: [255, 172, 172, 0.42], litOffset: 0.32,
  ranges: [['#69518a', '#a77796'], ['#4a3a6c', '#7b5980'], ['#2b2348', '#4b3960']],
  rim: [255, 200, 190, 0.38], fog: [228, 168, 182, 0.3],
  water: ['#e7a796', '#a76f8f', '#4b3a68', '#191430'],
  shore: '#231b3a', banks: ['#291f40', '#161127'], giant: '#090711', meadow: '#090711',
  haze: [200, 150, 170, 0.1], glint: [255, 212, 192],
  sunCore: '#fffdf0', sunEdge: '#ffc888',
  fireflies: 0.15, birds: 0.3, glass: [24, 16, 40, 0.46],
};

const SUNRISE = {
  sky: ['#2b4889', '#4e68a5', '#8984b7', '#d597a5', '#f6af8f', '#ffce95', '#ffe7b3'],
  glow: [255, 210, 150, 0.5], band: [255, 236, 180, 0.7], stars: 0,
  cloudBody: [122, 102, 152, 0.45], cloudLit: [255, 202, 162, 0.62], litOffset: 0.3,
  ranges: [['#9b83a8', '#dfa99f'], ['#6d5b88', '#af8797'], ['#3f355b', '#6d536f']],
  rim: [255, 220, 170, 0.6], fog: [255, 200, 172, 0.34],
  water: ['#ffd19f', '#df9f9f', '#796387', '#29233f'],
  shore: '#2d233f', banks: ['#322749', '#1b152f'], giant: '#0b0813', meadow: '#0b0813',
  haze: [240, 180, 170, 0.1], glint: [255, 236, 192],
  sunCore: '#fffdf2', sunEdge: '#ffd68e',
  fireflies: 0, birds: 1, glass: [30, 20, 44, 0.42],
};

const MORNING = {
  sky: ['#2e6db6', '#4884c6', '#6a9cd2', '#8db4dc', '#aec9e2', '#cddbe6', '#e4e9ea'],
  glow: [255, 246, 222, 0.32], band: [255, 250, 236, 0.38], stars: 0,
  cloudBody: [208, 220, 236, 0.6], cloudLit: [255, 255, 255, 0.78], litOffset: -0.22,
  ranges: [['#7e9bbf', '#b3c7db'], ['#5979a1', '#8da9c5'], ['#3d597d', '#6785a5']],
  rim: [255, 250, 230, 0.22], fog: [222, 233, 245, 0.34],
  water: ['#c5d7e7', '#8eafcb', '#4e7197', '#1f3957'],
  shore: '#1d3735', banks: ['#213f3c', '#132827'], giant: '#091514', meadow: '#081412',
  haze: [200, 220, 236, 0.08], glint: [255, 255, 242],
  sunCore: '#ffffff', sunEdge: '#fff3d6',
  fireflies: 0, birds: 1, glass: [16, 26, 42, 0.42],
};

const NOON = {
  sky: ['#2262ae', '#397ac2', '#5992ce', '#7dacda', '#a1c4e4', '#c3daec', '#dfeaf0'],
  glow: [255, 255, 242, 0.24], band: [255, 255, 245, 0.3], stars: 0,
  cloudBody: [222, 230, 243, 0.62], cloudLit: [255, 255, 255, 0.82], litOffset: -0.26,
  ranges: [['#89a7c7', '#bbcedf'], ['#6385ab', '#97b3cb'], ['#456389', '#6f8fad']],
  rim: [255, 255, 240, 0.14], fog: [226, 237, 247, 0.34],
  water: ['#cee0ed', '#93b5d1', '#51799f', '#1d3b5b'],
  shore: '#1c3833', banks: ['#20423b', '#122a25'], giant: '#081711', meadow: '#07140e',
  haze: [205, 225, 240, 0.08], glint: [255, 255, 250],
  sunCore: '#ffffff', sunEdge: '#fffbe8',
  fireflies: 0, birds: 1, glass: [16, 26, 42, 0.42],
};

const AFTERNOON = {
  sky: ['#2d5e9d', '#4977af', '#6f91bb', '#99adbd', '#c3c1b3', '#e3d1a9', '#f1ddaf'],
  glow: [255, 225, 170, 0.36], band: [255, 230, 182, 0.46], stars: 0,
  cloudBody: [196, 192, 208, 0.52], cloudLit: [255, 240, 212, 0.72], litOffset: -0.1,
  ranges: [['#898fa7', '#c3b7af'], ['#616b89', '#9999a7'], ['#3d4763', '#696b83']],
  rim: [255, 225, 170, 0.36], fog: [240, 220, 190, 0.3],
  water: ['#e5d7b7', '#a7a7b3', '#556789', '#1d2b47'],
  shore: '#222935', banks: ['#272f3b', '#151b25'], giant: '#090c11', meadow: '#080b0f',
  haze: [235, 215, 190, 0.08], glint: [255, 240, 202],
  sunCore: '#fffef6', sunEdge: '#ffeab8',
  fireflies: 0, birds: 1, glass: [22, 22, 36, 0.44],
};

const SUNSET = {
  sky: ['#0c0d2b', '#231b4a', '#57295e', '#a8405f', '#e36f4b', '#f8a95a', '#ffd690'],
  glow: [255, 196, 120, 0.55], band: [255, 228, 160, 0.75], stars: 0.55,
  cloudBody: [84, 42, 82, 0.52], cloudLit: [255, 182, 142, 0.66], litOffset: 0.32,
  ranges: [['#a3587c', '#e8896f'], ['#6b335e', '#b75e69'], ['#3c2146', '#743c57']],
  rim: [255, 214, 160, 0.55], fog: [246, 150, 120, 0.32],
  water: ['#f29d62', '#c4636a', '#6a335c', '#1b1028'],
  shore: '#2a1534', banks: ['#2b1632', '#170d1f'], giant: '#0a0610', meadow: '#09050c',
  haze: [210, 110, 115, 0.1], glint: [255, 226, 165],
  sunCore: '#fffdf0', sunEdge: '#ffc46e',
  fireflies: 0.8, birds: 0.6, glass: [24, 13, 30, 0.46],
};

const DUSK = {
  sky: ['#08091f', '#141537', '#291f4f', '#47295f', '#713568', '#a54f6b', '#cf7871'],
  glow: [230, 120, 110, 0.24], band: [240, 150, 122, 0.4], stars: 0.8,
  cloudBody: [40, 26, 60, 0.55], cloudLit: [222, 112, 122, 0.34], litOffset: 0.3,
  ranges: [['#593969', '#894f6f'], ['#3b2651', '#5d395d'], ['#211739', '#392547']],
  rim: [240, 150, 140, 0.24], fog: [170, 100, 130, 0.2],
  water: ['#b66971', '#794367', '#35234b', '#110b21'],
  shore: '#190f27', banks: ['#1b1127', '#0e0917'], giant: '#050309', meadow: '#050309',
  haze: [150, 90, 130, 0.08], glint: [240, 172, 152],
  sunCore: '#fffdf0', sunEdge: '#ffb070',
  fireflies: 1, birds: 0.15, glass: [20, 12, 32, 0.48],
};

// ---------------------------------------------------------------- weather

// How much the weather dulls the sky: 0 (none) … 1 (dark storm).
function weatherGloom(w) {
  const c = clamp(w.cloud ?? 0.5, 0, 1);
  switch (w.kind) {
    case 'clear': return 0;
    case 'partly': return 0.08 + 0.12 * c;
    case 'cloudy': return 0.45 + 0.3 * c;
    case 'fog': return 0.62;
    case 'drizzle': return 0.62 + 0.1 * w.intensity;
    case 'rain': return 0.68 + 0.18 * w.intensity;
    case 'snow': return 0.6 + 0.12 * w.intensity;
    case 'storm': return 0.92;
  }
  return 0;
}

// Pull every color toward a soft grey of the same brightness, so a sunset under
// cloud becomes a muted mauve-grey rather than a flat grey.
function weatherize(P, g, w) {
  const snow = w.kind === 'snow';
  // Storm light is dim; keep it dark enough that the white clock stays readable.
  const dark = { storm: 0.34, rain: 0.2, drizzle: 0.14, snow: 0.1, cloudy: 0.1, fog: 0.06 }[w.kind] || 0;
  const grey = ([r, gr, b, ...rest]) => {
    const lum = 0.3 * r + 0.59 * gr + 0.11 * b;
    const lift = snow ? 0.95 : 0.88;
    const t = [lum * 0.93 * lift + 6, lum * 0.96 * lift + 9, lum * lift + 16];
    const mixed = [r, gr, b].map((v, i) => lerp(v, t[i], g * 0.85) * (1 - dark * g));
    return [...mixed, ...rest];
  };
  const hex = (h) => toHex(grey(hexRgb(h)));
  const each = (v) => (typeof v === 'string' ? hex(v) : Array.isArray(v) && typeof v[0] === 'number' ? grey(v) : Array.isArray(v) ? v.map(each) : v);

  const out = {};
  for (const [k, v] of Object.entries(P)) out[k] = k === 'sunCore' || k === 'sunEdge' || k === 'season' ? v : each(v);
  const precip = ['drizzle', 'rain', 'snow', 'storm'].includes(w.kind);
  const fog = w.kind === 'fog' ? 1 : precip ? 0.45 : g * 0.3;
  out.starsClear = P.stars;
  out.stars = P.stars * Math.pow(1 - g, 2.5);
  out.glow = [...out.glow.slice(0, 3), out.glow[3] * (1 - g * 0.85)];
  out.band = [...out.band.slice(0, 3), out.band[3] * (1 - g * 0.6)];
  out.rim = [...out.rim.slice(0, 3), out.rim[3] * (1 - g)];
  out.fog = [...out.fog.slice(0, 3), Math.min(0.95, out.fog[3] + fog * 0.5)];
  out.haze = [...out.haze.slice(0, 3), Math.min(0.6, out.haze[3] + fog * 0.22)];
  // Overcast clouds are thicker and less lit.
  out.cloudBody = [...out.cloudBody.slice(0, 3), Math.min(0.95, out.cloudBody[3] + g * 0.25)];
  out.cloudLit = [...out.cloudLit.slice(0, 3), out.cloudLit[3] * (1 - g * 0.7)];
  // Fog (and to a lesser degree rain and snow) swallows distance: far ridges
  // fade almost into the mist, nearer ones less so.
  const mist = w.kind === 'fog' ? 0.55 + 0.45 * w.intensity : precip ? 0.3 : 0;
  if (mist) {
    const fogHex = toHex(out.fog.slice(0, 3).map((v) => v * 0.94));
    const into = (h, t) => blend(h, fogHex, t * mist);
    out.ranges = out.ranges.map((pair, i) => pair.map((h) => into(h, [0.85, 0.7, 0.55][i])));
    out.water = out.water.map((h, i) => into(h, [0.6, 0.5, 0.3, 0.1][i]));
    out.shore = into(out.shore, 0.5);
    out.banks = out.banks.map((h, i) => into(h, [0.4, 0.22][i]));
    out.fog = [...out.fog.slice(0, 3), Math.min(0.95, out.fog[3] + mist * 0.25)];
  }
  out.fireflies = precip ? 0 : P.fireflies * (1 - g * 0.6);
  out.birds = precip || w.kind === 'fog' ? 0 : P.birds * (1 - g);
  return out;
}

// ---------------------------------------------------------------- seasons

export const SEASONS = { auto: 'Follow the date', spring: 'Spring', summer: 'Summer', autumn: 'Autumn', winter: 'Winter' };

// The season for a date (meteorological: Dec–Feb is winter up north).
// South of the equator the seasons are the other way round.
export function seasonOf(date = new Date(), southern = false) {
  const m = date.getMonth();
  const north = m <= 1 || m === 11 ? 'winter' : m <= 4 ? 'spring' : m <= 7 ? 'summer' : 'autumn';
  if (!southern) return north;
  return { winter: 'summer', spring: 'autumn', summer: 'winter', autumn: 'spring' }[north];
}

const lumOf = ([r, g, b]) => 0.3 * r + 0.59 * g + 0.11 * b;

// Recolors the land for a season. Colors keep their brightness, so night stays
// dark and the white clock stays readable; only the hue and the snow change.
export function seasonize(P, season) {
  if (!season || season === 'summer') return { ...P, season: 'summer' };
  const light = clamp(lumOf(hexRgb(P.sky[6])) / 190, 0.08, 1); // how bright the low sky is
  const tint = (hex, [kr, kg, kb], amount) => {
    const c = hexRgb(hex);
    const l = lumOf(c);
    const t = [c[0] * kr, c[1] * kg, c[2] * kb];
    const k = l / Math.max(1, lumOf(t)); // keep the brightness
    return toHex(c.map((v, i) => lerp(v, t[i] * k, amount)));
  };
  // Snow: the sky's own light, a little blue in shadow.
  const snowCol = blend(P.sky[6], '#e8eefc', 0.55);
  const snowy = (hex, amount) => blend(hex, snowCol, amount * (0.35 + 0.65 * light));
  const out = { ...P, season };
  if (season === 'autumn') {
    out.banks = P.banks.map((h) => tint(h, [1.55, 0.95, 0.55], 0.75));
    out.meadow = tint(P.meadow, [1.5, 1.05, 0.55], 0.7);
    out.shore = tint(P.shore, [1.35, 0.95, 0.65], 0.5);
    out.leaf = [[226, 120, 52], [196, 78, 44], [232, 170, 70]].map((c) => c.map((v) => v * (0.35 + 0.65 * light)));
  } else if (season === 'spring') {
    out.banks = P.banks.map((h) => tint(h, [0.85, 1.25, 0.8], 0.6));
    out.meadow = tint(P.meadow, [0.85, 1.3, 0.75], 0.65);
    out.blossom = [255, 196, 218].map((v) => v * (0.4 + 0.6 * light));
  } else if (season === 'winter') {
    out.banks = P.banks.map((h, i) => snowy(h, [0.55, 0.45][i]));
    out.meadow = snowy(P.meadow, 0.6);
    out.shore = snowy(P.shore, 0.25);
    out.snow = hexRgb(snowCol).map((v) => v * (0.4 + 0.6 * light));
    out.water = P.water.map((h, i) => blend(h, snowCol, [0.12, 0.08, 0.04, 0][i])); // a cold, pale lake
    out.fireflies = 0;
  }
  return out;
}

// ---------------------------------------------------------------- blending

function hexRgb(hex) {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
const toHex = (rgb) => '#' + rgb.map((v) => Math.round(clamp(v, 0, 255)).toString(16).padStart(2, '0')).join('');

function blend(a, b, t) {
  if (typeof a === 'number') return lerp(a, b, t);
  if (typeof a === 'string') {
    const x = hexRgb(a), y = hexRgb(b);
    return toHex(x.map((v, i) => lerp(v, y[i], t)));
  }
  if (Array.isArray(a)) return a.map((v, i) => blend(v, b[i], t));
  const out = {};
  for (const k of Object.keys(a)) out[k] = blend(a[k], b[k], t);
  return out;
}

export const rgba = ([r, g, b, a = 1], alphaScale = 1) =>
  `rgba(${Math.round(r)}, ${Math.round(g)}, ${Math.round(b)}, ${(a * alphaScale).toFixed(3)})`;

// Fixed looks for people who prefer one scene all day.
export const MODES = {
  auto: 'Follow the time of day',
  dawn: 'Sunrise',
  day: 'Daytime',
  sunset: 'Sunset',
  night: 'Night',
};

// Everything the painter needs for a given moment.
// weather (optional) comes from lib/weather.js sceneWeather().
export function skyState(mode = 'auto', date = new Date(), weather = null, season = null) {
  const est = sunTimes(date);
  // Real sunrise/sunset for your city when we have it, otherwise the estimate.
  const R = weather?.sunrise ?? est.rise;
  const S = weather?.sunset ?? est.set;
  const fixed = { dawn: R + 0.25, day: R + 1.5, sunset: S - 0.3, night: S + 4 };
  const hour = fixed[mode] ?? date.getHours() + date.getMinutes() / 60;

  const keys = [
    [R - 1.6, NIGHT, 'night'], [R - 0.6, DAWN, 'dawn'], [R + 0.35, SUNRISE, 'sunrise'],
    [R + 2.2, MORNING, 'day'], [(R + S) / 2, NOON, 'day'], [S - 2.2, AFTERNOON, 'day'],
    [S - 0.3, SUNSET, 'sunset'], [S + 0.55, DUSK, 'dusk'], [S + 1.6, NIGHT, 'night'],
  ];

  let palette = NIGHT, phase = 'night';
  for (let i = 0; i < keys.length - 1; i++) {
    const [h0, p0, n0] = keys[i];
    const [h1, p1, n1] = keys[i + 1];
    if (hour >= h0 && hour < h1) {
      const t = smooth((hour - h0) / (h1 - h0));
      palette = blend(p0, p1, t);
      phase = t < 0.5 ? n0 : n1;
      break;
    }
  }

  // The sun: rises bottom-left, sets bottom-right, and is above the top of the
  // screen around midday so it never sits behind the clock.
  const dayT = (hour - R) / (S - R);
  const up = Math.sin(Math.PI * clamp(dayT, 0, 1)); // 0 at the horizon, 1 at noon
  const sun = {
    xf: dayT < 0.5 ? 0.215 + 0.06 * up : 0.785 - 0.06 * up,
    // Height in units of the scene, relative to the horizon (negative = above it).
    rise: dayT < 0 ? dayT * 4 : dayT > 1 ? (1 - dayT) * 4 : up,
    visible: dayT > -0.03 && dayT < 1.03,
  };

  const phaseOfMoon = moonPhase(date);
  const gloom = weather ? weatherGloom(weather) : 0;
  if (season) palette = seasonize(palette, season);
  if (weather) palette = weatherize(palette, gloom, weather);
  sun.dim = gloom;
  return {
    weather,
    gloom,
    palette,
    phase,
    sun,
    moon: {
      phase: phaseOfMoon,
      lit: (1 - Math.cos(2 * Math.PI * phaseOfMoon)) / 2, // 0 new … 1 full
      // Stars fade under cloud, so the moon does too (a bit more slowly).
      visible: clamp(((palette.starsClear ?? palette.stars) - 0.62) / 0.3, 0, 1) * clamp(1 - gloom * 1.4, 0, 1),
      // Crosses the sky through the night: rises left after dusk, arcs over the
      // top (above the clock), sets right before dawn.
      ...moonPath(hour, R, S),
    },
    hour,
  };
}
