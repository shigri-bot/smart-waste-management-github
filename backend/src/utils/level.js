/**
 * Waste level maths. distance = sensor -> waste surface (cm).
 * level% = (empty - distance) / (empty - full) * 100, clamped to 0..100.
 * With full = 0 this equals the formula in the spec: ((100 - 30) / 100) * 100 = 70%.
 */
function levelFromDistance(distance, empty, full = 0) {
  const span = Number(empty) - Number(full);
  if (!(span > 0)) throw new Error('empty distance must be greater than full distance');
  const pct = ((Number(empty) - Number(distance)) / span) * 100;
  return Math.round(Math.min(100, Math.max(0, pct)) * 10) / 10;
}

/** Map a level to the bin status using the bin's own thresholds. */
function statusFromLevel(level, bin) {
  const warn = bin.warning_threshold ?? 75;
  const full = bin.full_threshold ?? 90;
  const crit = bin.critical_threshold ?? 95;
  if (level >= crit) return 'critical';
  if (level >= full) return 'full';
  if (level >= warn) return 'nearly_full';
  if (level >= 50) return 'half';
  if (level >= 20) return 'normal';
  return 'low';
}
const STATUS_RANK = { offline: -1, low: 0, normal: 1, half: 2, nearly_full: 3, full: 4, critical: 5 };
module.exports = { levelFromDistance, statusFromLevel, STATUS_RANK };
