import { describe, it, expect } from 'vitest';
import { distanceKm, describeLocation } from '../utils/mapView';

const tracking = { depot: { name: 'Depot', lat: 33.6844, lng: 73.0479 }, stops: [{ name: 'F-6', lat: 33.7294, lng: 73.0754 }] };

describe('tracking map helpers', () => {
  it('measures distance', () => { expect(distanceKm({ lat: 0, lng: 0 }, { lat: 0, lng: 1 })).toBeCloseTo(111.2, 0); });
  it('names the closest known place, else shows coordinates', () => {
    expect(describeLocation({ lat: 33.7295, lng: 73.0755 }, tracking)).toBe('Near F-6');
    expect(describeLocation({ lat: 33.6, lng: 73.2 }, tracking)).toBe('33.6000, 73.2000');
    expect(describeLocation({ lat: null }, tracking)).toBe('No position yet');
  });
});
