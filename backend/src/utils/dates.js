const cfg = require('../config/env');
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const TZ = cfg.timezone;
/** Mongo $dateToString expression in the configured timezone. */
const dts = (format, field = '$recorded_at') => ({ $dateToString: { format, date: field, timezone: TZ } });
const label = (ymd) => `${ymd.slice(8, 10)} ${MON[Number(ymd.slice(5, 7)) - 1]}`;               // '2026-12-09' -> '09 Dec'
const hourLabel = (s) => `${label(s.slice(0, 10))} ${s.slice(11, 13)}:00`;                        // '2026-12-09 14' -> '09 Dec 14:00'
const ymd = (d) => new Date(d).toISOString().slice(0, 10);
/** Inclusive list of YYYY-MM-DD between two dates. */
function days(from, to) {
  const out = []; for (let t = new Date(from + 'T00:00:00Z').getTime(); t <= new Date(to + 'T00:00:00Z').getTime(); t += 86400_000) out.push(ymd(t)); return out;
}
const startOf = (d) => new Date(`${d}T00:00:00.000Z`);
const endOf = (d) => new Date(new Date(`${d}T00:00:00.000Z`).getTime() + 86400_000);
/** Midnight today in the configured timezone, as a Date. */
function startOfToday(now = new Date(), tz = TZ) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' })
    .formatToParts(now).map((x) => [x.type, x.value]));
  const offset = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - Math.floor(now.getTime() / 1000) * 1000;
  return new Date(Date.UTC(+p.year, +p.month - 1, +p.day) - offset);
}
module.exports = { startOfToday, dts, label, hourLabel, ymd, days, startOf, endOf, TZ };
