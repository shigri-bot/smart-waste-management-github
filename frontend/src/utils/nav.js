// permission needed to open each staff page (mirrors the API rules; the API is what actually enforces them)
export const PAGE_PERM = {
  '/admin': 'dashboard.view', '/admin/bins': 'bins.view', '/admin/monitoring': 'bins.view', '/admin/map': 'bins.view',
  '/admin/employees': 'employees.view', '/admin/vehicles': 'vehicles.view', '/admin/tracking': 'vehicles.view', '/admin/routes': 'routes.view', '/admin/predictions': 'predictions.view',
  '/admin/schedules': 'schedules.view', '/admin/collections': 'collections.view', '/admin/alerts': 'alerts.view', '/admin/reports': 'reports.view',
  '/admin/settings': 'settings.manage', '/admin/users': 'users.manage',
};
export const roleLabel = (r) => ({ admin: 'Administrator', supervisor: 'Supervisor', viewer: 'Viewer', employee: 'Driver' }[r] || r);
export const isStaff = (u) => !!u && u.role !== 'employee';
export const can = (u, perm) => !!u && (u.permissions?.includes('*') || u.permissions?.includes(perm));
export const firstAllowed = (u) => Object.entries(PAGE_PERM).find(([, p]) => can(u, p))?.[0] || '/admin/profile';
