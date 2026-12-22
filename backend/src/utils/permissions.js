/**
 * Permission model.
 *  - role 'admin'      : every permission, always (cannot be restricted)
 *  - role 'supervisor' : operational control, no settings / user management (default preset)
 *  - role 'viewer'     : read-only access to every module (default preset)
 *  - role 'employee'   : driver app only; uses dedicated employee endpoints, no staff permissions
 * Supervisors and viewers can be customised per user with any subset of the permissions below.
 */
const CATALOG = [
  { group: 'Overview', items: [['dashboard.view', 'View the dashboard']] },
  { group: 'Bins & monitoring', items: [['bins.view', 'View bins, live monitoring, map and sensors'], ['bins.manage', 'Add, edit and deactivate bins and devices']] },
  { group: 'Employees', items: [['employees.view', 'View employees'], ['employees.manage', 'Add, edit and deactivate employees']] },
  { group: 'Vehicles', items: [['vehicles.view', 'View vehicles'], ['vehicles.manage', 'Add, edit vehicles and set positions']] },
  { group: 'Routes', items: [['routes.view', 'View routes'], ['routes.manage', 'Generate, assign and delete routes']] },
  { group: 'AI predictions', items: [['predictions.view', 'View predictions'], ['predictions.manage', 'Run predictions and train the model']] },
  { group: 'Schedules', items: [['schedules.view', 'View schedules'], ['schedules.manage', 'Create, edit and delete schedules']] },
  { group: 'Collections', items: [['collections.view', 'View all waste collections'], ['collections.manage', 'Create tasks, reschedule and cancel collections']] },
  { group: 'Alerts', items: [['alerts.view', 'View alerts and receive in-app notifications'], ['alerts.manage', 'Acknowledge/resolve alerts; receive SMS and email']] },
  { group: 'Reports', items: [['reports.view', 'View and export reports']] },
  { group: 'Administration', items: [['settings.manage', 'Change system settings'], ['users.manage', 'Manage users, approvals and permissions']] },
];
const ALL = CATALOG.flatMap((g) => g.items.map(([k]) => k));
const ROLES = ['admin', 'supervisor', 'viewer', 'employee'];
const STAFF_ROLES = ['admin', 'supervisor', 'viewer'];
const ROLE_LABEL = { admin: 'Administrator', supervisor: 'Supervisor', viewer: 'Viewer', employee: 'Driver / employee' };
const ROLE_PRESETS = {
  admin: ALL,
  supervisor: ALL.filter((p) => !['settings.manage', 'users.manage'].includes(p)),
  viewer: ALL.filter((p) => p.endsWith('.view')),
  employee: [],
};

/** Keep only known permissions; a *.manage permission implies its *.view. */
function normalize(perms = []) {
  const set = new Set((perms || []).filter((p) => ALL.includes(p)));
  for (const p of [...set]) if (p.endsWith('.manage')) { const v = p.replace('.manage', '.view'); if (ALL.includes(v)) set.add(v); }
  return ALL.filter((p) => set.has(p));
}
/** What the user can really do right now. Admin => ['*']. */
function effective(user) {
  if (user.role === 'admin') return ['*'];
  if (user.role === 'employee') return [];
  return normalize(user.permissions);
}
const can = (user, perm) => { const e = effective(user); return e.includes('*') || e.includes(perm); };
module.exports = { CATALOG, ALL, ROLES, STAFF_ROLES, ROLE_LABEL, ROLE_PRESETS, normalize, effective, can };
