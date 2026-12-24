/** Pure helpers for the tracking map panels. */
export function distanceKm(a, b) {
  const rad = (d) => (d * Math.PI) / 180;
  const h = Math.sin(rad(b.lat - a.lat) / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}
/** "Near <bin or depot>" from our own data, so no address service is called while the truck moves. */
export function describeLocation(vehicle, tracking) {
  if (vehicle?.lat == null) return 'No position yet';
  const places = [...(tracking?.depot ? [tracking.depot] : []), ...(tracking?.stops || []).filter((s) => s.lat != null)];
  let best = null;
  for (const p of places) { const km = distanceKm(vehicle, p); if (!best || km < best.km) best = { name: p.name, km }; }
  if (best && best.km <= 0.5) return `Near ${best.name}`;
  return `${vehicle.lat.toFixed(4)}, ${vehicle.lng.toFixed(4)}`;
}
export const km = (v, estimate = true) => (v == null ? '—' : `${estimate ? '≈' : ''}${v} km`);
