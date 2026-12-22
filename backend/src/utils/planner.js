const { haversine } = require('./geo');

/**
 * Heuristic VRP: priority selection -> capacity-aware cheapest insertion -> 2-opt improvement.
 * Distances are haversine x road_factor (ESTIMATES, not live road routing).
 * Pure function (no DB) so it can be unit-tested. Exported as `plan`.
 */
function plan({ depot, bins, vehicles, roadFactor = 1.3 }) {
  const d = (a, b) => haversine(a, b) * roadFactor;
  const routes = vehicles.map((v) => ({ vehicle: v, stops: [], load: 0 }));
  // highest priority first so urgent bins claim capacity first
  const queue = [...bins].sort((a, b) => b.priority - a.priority);
  const unassigned = [];
  for (const bin of queue) {
    let best = null;
    for (const r of routes) {
      if (r.load + bin.load > r.vehicle.capacity_liters) continue;
      const seq = [depot, ...r.stops, depot];
      for (let i = 0; i < seq.length - 1; i++) {
        const extra = d(seq[i], bin) + d(bin, seq[i + 1]) - d(seq[i], seq[i + 1]);
        if (!best || extra < best.extra) best = { r, pos: i, extra };
      }
    }
    if (!best) { unassigned.push(bin); continue; }
    best.r.stops.splice(best.pos, 0, bin);
    best.r.load += bin.load;
  }
  const length = (stops) => { const s = [depot, ...stops, depot]; let t = 0; for (let i = 0; i < s.length - 1; i++) t += d(s[i], s[i + 1]); return t; };
  for (const r of routes) { // 2-opt
    let improved = true;
    while (improved && r.stops.length > 2) {
      improved = false;
      for (let i = 0; i < r.stops.length - 1; i++) for (let j = i + 1; j < r.stops.length; j++) {
        const cand = [...r.stops.slice(0, i), ...r.stops.slice(i, j + 1).reverse(), ...r.stops.slice(j + 1)];
        if (length(cand) + 1e-9 < length(r.stops)) { r.stops = cand; improved = true; }
      }
    }
    r.distanceKm = r.stops.length ? length(r.stops) : 0;
  }
  return { routes: routes.filter((r) => r.stops.length), unassigned };
}

module.exports = { plan };
