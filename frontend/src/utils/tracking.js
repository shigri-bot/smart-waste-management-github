import { ago } from './format';

export const VEH_STATUS = {
  moving: { label: 'Moving', tone: 'ok', glyph: '▶' },
  stopped: { label: 'Stopped', tone: 'warn', glyph: '■' },
  offline: { label: 'Offline', tone: 'neutral', glyph: '✕' },
  maintenance: { label: 'Maintenance', tone: 'bad', glyph: 'M' },
};
export const FIX_LABEL = { fix: 'GPS fix', no_fix: 'Online, no satellite fix', lost: 'Signal lost (last known position)', never: 'No position yet' };
/** Where a position came from. Simulated data must never look like hardware data. */
export const SOURCE = { hardware: { label: 'HARDWARE', tone: 'ok' }, gps: { label: 'Phone GPS', tone: 'info' }, simulated: { label: 'SIMULATED', tone: 'warn' } };
export const sourceOf = (s) => SOURCE[s] || { label: 'No data', tone: 'neutral' };

export function filterFleet(list, { q = '', driver = '', status = '' }) {
  const needle = q.trim().toLowerCase();
  return list.filter((v) => (!needle || `${v.reg_number} ${v.driver_name || ''} ${v.device_id || ''}`.toLowerCase().includes(needle))
    && (!driver || v.driver_name === driver) && (!status || v.status === status));
}
/** Merge a socket event into the fleet list (partial payloads keep the other fields). */
export const mergeVehicle = (list, p) => (list || []).map((v) => (v.id === p.id ? { ...v, ...p, route: v.route } : v));
export const lastUpdate = (v) => (v.last_location_at ? ago(v.last_location_at) : 'never');
