import { describe, expect, it } from 'vitest';
import { filterFleet, mergeVehicle, sourceOf } from '../utils/tracking';

const fleet = [{ id: '1', reg_number: 'ICT-1024', driver_name: 'Ali', status: 'moving', route: { id: 'r' } }, { id: '2', reg_number: 'ICT-2048', driver_name: 'Sana', status: 'offline' }];
describe('tracking helpers', () => {
  it('searches and filters by driver and status', () => {
    expect(filterFleet(fleet, { q: '2048' }).map((v) => v.id)).toEqual(['2']);
    expect(filterFleet(fleet, { driver: 'Ali', status: 'moving' }).map((v) => v.id)).toEqual(['1']);
    expect(filterFleet(fleet, { driver: 'Ali', status: 'offline' })).toEqual([]);
  });
  it('merges live updates without losing the route', () => {
    const out = mergeVehicle(fleet, { id: '1', lat: 1, lng: 2, status: 'stopped' });
    expect(out[0]).toMatchObject({ lat: 1, status: 'stopped', route: { id: 'r' }, reg_number: 'ICT-1024' });
    expect(out[1]).toBe(fleet[1]);
  });
  it('never labels simulated positions as hardware', () => {
    expect(sourceOf('simulated').label).toBe('SIMULATED');
    expect(sourceOf('hardware').label).toBe('HARDWARE');
    expect(sourceOf(undefined).label).toBe('No data');
  });
});
