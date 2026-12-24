// Real weather for the scene, from Open-Meteo (free, no account or key).
// Only two things are ever sent to it: the city name you search for, and that
// city's coordinates (rounded) when fetching the forecast.
import { get, set } from './store.js';

const FORECAST = 'https://api.open-meteo.com/v1/forecast';
const GEOCODE = 'https://geocoding-api.open-meteo.com/v1/search';
export const STALE_MS = 30 * 60000; // refresh every half hour
const TOO_OLD_MS = 3 * 3600e3;      // after this, don't show old weather at all

// WMO weather codes → what the scene draws.
// kind: clear | partly | cloudy | fog | drizzle | rain | snow | storm
const CODES = {
  0: ['clear', 'Clear', 0], 1: ['clear', 'Mostly clear', 0], 2: ['partly', 'Partly cloudy', 0],
  3: ['cloudy', 'Overcast', 0], 45: ['fog', 'Fog', 0.7], 48: ['fog', 'Freezing fog', 0.8],
  51: ['drizzle', 'Light drizzle', 0.25], 53: ['drizzle', 'Drizzle', 0.35], 55: ['drizzle', 'Heavy drizzle', 0.45],
  56: ['drizzle', 'Freezing drizzle', 0.3], 57: ['drizzle', 'Freezing drizzle', 0.45],
  61: ['rain', 'Light rain', 0.45], 63: ['rain', 'Rain', 0.7], 65: ['rain', 'Heavy rain', 1],
  66: ['rain', 'Freezing rain', 0.55], 67: ['rain', 'Freezing rain', 0.85],
  71: ['snow', 'Light snow', 0.4], 73: ['snow', 'Snow', 0.7], 75: ['snow', 'Heavy snow', 1], 77: ['snow', 'Snow grains', 0.35],
  80: ['rain', 'Showers', 0.5], 81: ['rain', 'Showers', 0.75], 82: ['rain', 'Heavy showers', 1],
  85: ['snow', 'Snow showers', 0.55], 86: ['snow', 'Heavy snow showers', 0.9],
  95: ['storm', 'Thunderstorm', 0.85], 96: ['storm', 'Thunderstorm, hail', 0.95], 99: ['storm', 'Thunderstorm, hail', 1],
};

export function describe(code) {
  const [kind, label, intensity] = CODES[code] || CODES[2];
  return { kind, label, intensity };
}

const DEFAULT_CLOUD = { clear: 0.08, partly: 0.45, cloudy: 0.95, fog: 0.9, drizzle: 0.9, rain: 0.95, snow: 0.95, storm: 1 };

// Search cities by name: [{name, region, country, lat, lon}]
export async function searchPlaces(query) {
  const url = `${GEOCODE}?count=6&language=${encodeURIComponent(navigator.language.slice(0, 2) || 'en')}&name=${encodeURIComponent(query)}`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Search failed (${res.status})`);
  const data = await res.json();
  return (data.results || []).map((r) => ({
    name: r.name,
    region: [r.admin1, r.country_code].filter(Boolean).join(', '),
    lat: Math.round(r.latitude * 100) / 100,
    lon: Math.round(r.longitude * 100) / 100,
  }));
}

// Fetch and save the current weather. Safe to call often: it does nothing
// unless the saved weather is older than half an hour (or force is true).
export async function refreshWeather(force = false) {
  const settings = await get('weatherSettings');
  if (!settings.enabled || !settings.place) return null;
  const cached = await get('weather');
  const samePlace = cached?.lat === settings.place.lat && cached?.lon === settings.place.lon;
  if (!force && samePlace && Date.now() - cached.fetched < STALE_MS) return cached;

  const { lat, lon } = settings.place;
  const url = `${FORECAST}?latitude=${lat}&longitude=${lon}` +
    '&current=temperature_2m,weather_code,cloud_cover,wind_speed_10m' +
    '&daily=sunrise,sunset&forecast_days=1&timezone=auto';
  const res = await fetch(url);
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.error || !data.current) throw new Error(data.reason || `Weather unavailable (${res.status})`);

  const c = data.current;
  const weather = {
    fetched: Date.now(),
    lat, lon,
    tempC: c.temperature_2m,
    code: c.weather_code,
    cloud: typeof c.cloud_cover === 'number' ? c.cloud_cover / 100 : null,
    windKmh: c.wind_speed_10m ?? 8,
    // Local times at that place, e.g. "2026-12-24T07:20"
    sunrise: data.daily?.sunrise?.[0] || null,
    sunset: data.daily?.sunset?.[0] || null,
  };
  await set('weather', weather);
  return weather;
}

const hoursOf = (iso) => {
  const m = /T(\d\d):(\d\d)/.exec(iso || '');
  return m ? Number(m[1]) + Number(m[2]) / 60 : null;
};

// What the scene needs, or null when weather is off, unset or out of date.
// `override` ('rain', 'snow', ...) lets a page preview a kind of weather.
export function sceneWeather(settings, weather, override) {
  if (override) {
    const code = { clear: 0, partly: 2, cloudy: 3, fog: 45, drizzle: 53, rain: 63, snow: 73, storm: 95 }[override] ?? 3;
    return { ...describe(code), cloud: DEFAULT_CLOUD[describe(code).kind], wind: 0.35, sunrise: null, sunset: null };
  }
  if (!settings?.enabled || !settings.place || !weather) return null;
  if (weather.lat !== settings.place.lat || weather.lon !== settings.place.lon) return null;
  if (Date.now() - weather.fetched > TOO_OLD_MS) return null;
  const d = describe(weather.code);
  const today = new Date().toLocaleDateString('en-CA');
  const sameDay = (weather.sunrise || '').startsWith(today);
  return {
    ...d,
    cloud: weather.cloud ?? DEFAULT_CLOUD[d.kind],
    wind: Math.min(1, (weather.windKmh || 0) / 45), // 0 calm … 1 gale
    sunrise: sameDay ? hoursOf(weather.sunrise) : null,
    sunset: sameDay ? hoursOf(weather.sunset) : null,
  };
}

export function fmtTemp(tempC, units) {
  if (typeof tempC !== 'number') return '';
  return units === 'F' ? `${Math.round(tempC * 9 / 5 + 32)}°` : `${Math.round(tempC)}°`;
}

// Fahrenheit for the US and a few others, Celsius everywhere else.
export const defaultUnits = () => (/^en-(US|LR)|-(US|BS|BZ|KY|PW)$/.test(navigator.language) ? 'F' : 'C');

export const WEATHER_ICON = {
  clear: 'sun', partly: 'partly', cloudy: 'cloud', fog: 'fog', drizzle: 'rain', rain: 'rain', snow: 'snow', storm: 'storm',
};

export async function loadSceneWeather(override) {
  const [settings, weather] = await Promise.all([get('weatherSettings'), get('weather')]);
  return sceneWeather(settings, weather, override);
}
