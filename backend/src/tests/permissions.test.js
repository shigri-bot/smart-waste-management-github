const test = require('node:test');
const assert = require('node:assert');
const P = require('../utils/permissions');

test('admin always has everything, employee never has staff permissions', () => {
  assert.deepStrictEqual(P.effective({ role: 'admin', permissions: [] }), ['*']);
  assert.ok(P.can({ role: 'admin', permissions: [] }, 'users.manage'));
  assert.deepStrictEqual(P.effective({ role: 'employee', permissions: ['users.manage'] }), []);
  assert.ok(!P.can({ role: 'employee', permissions: ['users.manage'] }, 'users.manage'));
});
test('presets: viewer is read-only, supervisor cannot administer', () => {
  assert.ok(P.ROLE_PRESETS.viewer.every((p) => p.endsWith('.view')));
  assert.ok(!P.ROLE_PRESETS.supervisor.includes('users.manage') && !P.ROLE_PRESETS.supervisor.includes('settings.manage'));
  assert.ok(P.ROLE_PRESETS.supervisor.includes('routes.manage'));
});
test('manage implies view; unknown permissions are dropped', () => {
  assert.deepStrictEqual(P.normalize(['bins.manage', 'made.up']), ['bins.view', 'bins.manage']);
});
test('custom staff permissions are honoured exactly', () => {
  const u = { role: 'viewer', permissions: ['reports.view'] };
  assert.ok(P.can(u, 'reports.view')); assert.ok(!P.can(u, 'bins.view'));
});
test('every preset permission exists in the catalog', () => {
  Object.values(P.ROLE_PRESETS).flat().forEach((p) => assert.ok(P.ALL.includes(p), p));
});
