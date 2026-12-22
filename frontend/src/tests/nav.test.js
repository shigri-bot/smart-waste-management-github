import { describe, expect, it } from 'vitest';
import { can, firstAllowed, isStaff } from '../utils/nav';

describe('permission helpers', () => {
  it('admin wildcard passes everything', () => expect(can({ permissions: ['*'] }, 'anything.manage')).toBe(true));
  it('checks exact permissions', () => { const u = { permissions: ['reports.view'] }; expect(can(u, 'reports.view')).toBe(true); expect(can(u, 'bins.view')).toBe(false); });
  it('drivers are not staff', () => { expect(isStaff({ role: 'employee' })).toBe(false); expect(isStaff({ role: 'viewer' })).toBe(true); });
  it('sends a user without dashboard access to their first allowed page', () => expect(firstAllowed({ permissions: ['reports.view'] })).toBe('/admin/reports'));
  it('falls back to profile when nothing is allowed', () => expect(firstAllowed({ permissions: [] })).toBe('/admin/profile'));
});
