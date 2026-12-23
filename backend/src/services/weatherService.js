/** Open-Meteo forecast (https://open-meteo.com). No key; free tier is NON-COMMERCIAL, < 10,000 calls/day, CC BY 4.0. */
const { getJson, cache } = require('../utils/external');
const { getSettings } = require('../utils/settings');
const cfg = require('../config/env');

const seen = cache(30 * 60_000);
async function forecast() {
  if (process.env.WEATHER_ENABLED === 'false') return { available: false, reason: 'Weather is disabled (WEATHER_ENABLED=false)' };
  const s = await getSettings();
  const key = `${s.depot_lat},${s.depot_lng}`;
  const hit = seen.get(key);
  if (hit) return hit;
  try {
    const q = `latitude=${s.depot_lat}&longitude=${s.depot_lng}&current=temperature_2m,precipitation&daily=temperature_2m_max,precipitation_probability_max,precipitation_sum&forecast_days=3&timezone=${encodeURIComponent(cfg.timezone)}`;
    const r = await getJson(`https://api.open-meteo.com/v1/forecast?${q}`);
    const days = r.daily.time.map((date, i) => ({ date, max_c: r.daily.temperature_2m_max[i], rain_chance: r.daily.precipitation_probability_max[i], rain_mm: r.daily.precipitation_sum[i] }));
    const advice = [];
    if (days.slice(0, 2).some((d) => d.rain_chance >= 60)) advice.push('Rain likely: allow extra route time and check low-lying bins.');
    if (days.slice(0, 2).some((d) => d.max_c >= 38)) advice.push('Very hot: collect food-waste bins early to limit odour.');
    return seen.set(key, { available: true, temperature_c: r.current.temperature_2m, precipitation_mm: r.current.precipitation, days, advice, attribution: 'Weather data by Open-Meteo.com (CC BY 4.0)' });
  } catch (e) { return { available: false, reason: `Weather service unavailable (${e.message})` }; }
}
module.exports = { forecast };
