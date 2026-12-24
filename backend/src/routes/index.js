const router = require('express').Router();
const { authenticate, authorize, requirePermission, canView } = require('../middleware/auth');
const { validate } = require('../middleware/validate');
const { deviceAuth, trackerAuth } = require('../middleware/deviceAuth');
const { authLimiter, iotLimiter, iotIpLimiter } = require('../middleware/security');
const v = require('../validators');
const { z } = require('zod');
const auth = require('../controllers/auth.controller');
const bins = require('../controllers/bins.controller');
const people = require('../controllers/people.controller');
const ops = require('../controllers/ops.controller');
const dash = require('../controllers/dashboard.controller');
const reports = require('../controllers/reports.controller');
const sensorsRoute = require('../controllers/bins.controller');
const users = require('../controllers/users.controller');
const track = require('../controllers/tracking.controller');

const any = [authenticate];
/** P('bins.manage') -> must hold that permission (admin always does; drivers never). V('bins.view') -> drivers may read, staff need the permission. */
const P = (...p) => [authenticate, requirePermission(...p)];
const V = (p) => [authenticate, canView(p)];
const idParam = validate(z.object({ id: v.id }).passthrough(), 'params');

router.get('/health', (_req, res) => res.json({ success: true, data: { status: 'ok', time: new Date().toISOString() } }));

// ---- auth (no public registration: admins are seeded, employees are created by admins) ----
router.post('/auth/register', authLimiter, validate(v.register), auth.register);
router.post('/auth/login', authLimiter, validate(v.login), auth.login);
router.post('/auth/forgot-password', authLimiter, validate(v.forgot), auth.forgot);
router.post('/auth/reset-password', authLimiter, validate(v.reset), auth.reset);
router.post('/auth/refresh', authLimiter, validate(v.refreshBody), auth.refresh);
router.post('/auth/logout', validate(v.refreshBody), auth.logout);
router.post('/auth/logout-all', ...any, auth.logoutAll);
router.get('/auth/me', ...any, auth.me);
router.put('/auth/profile', ...any, validate(v.profile), auth.updateProfile);
router.put('/auth/password', ...any, validate(v.changePassword), auth.changePassword);

// ---- IoT ----
router.post('/iot/sensor-data', iotIpLimiter, iotLimiter, validate(v.sensorData), deviceAuth, bins.ingest);
router.post('/iot/vehicle-location', iotIpLimiter, iotLimiter, validate(v.vehicleTelemetry), trackerAuth, track.ingest);
// One device registry for bin sensors and GPS trackers; the controller narrows by device type.
router.get('/sensors', ...P('bins.view', 'vehicles.view'), sensorsRoute.sensors);
router.get('/sensors/:id', ...P('bins.view', 'vehicles.view'), idParam, bins.sensorGet);
router.post('/sensors', ...P('bins.manage', 'vehicles.manage'), validate(v.sensorCreate), bins.sensorCreate);
router.put('/sensors/:id', ...P('bins.manage', 'vehicles.manage'), idParam, validate(v.sensorToggle), bins.sensorUpdate);
router.post('/sensors/:id/rotate-key', ...P('bins.manage', 'vehicles.manage'), idParam, bins.sensorRotate);

// ---- live tracking, maps and free external services ----
router.get('/tracking/vehicles', ...P('vehicles.view'), track.fleet);
router.get('/tracking/routes/:id', ...V('routes.view'), idParam, track.routeTracking);
router.get('/vehicles/:id/today', ...P('vehicles.view'), idParam, track.today);
router.get('/vehicles/:id/positions', ...P('vehicles.view'), idParam, track.history);
router.get('/geo/search', ...P('bins.manage', 'settings.manage'), track.geoSearch);
router.get('/geo/reverse', ...P('bins.manage', 'vehicles.view', 'settings.manage'), track.geoReverse);
router.get('/weather', ...any, track.weather);

// ---- bins (employees may read) ----
router.get('/bins', ...V('bins.view'), bins.list);
router.get('/bins/:id', ...V('bins.view'), idParam, bins.get);
router.get('/bins/:id/readings', ...V('bins.view'), idParam, bins.readings);
router.post('/bins', ...P('bins.manage'), validate(v.bin), bins.create);
router.put('/bins/:id', ...P('bins.manage'), idParam, validate(v.bin), bins.update);
router.delete('/bins/:id', ...P('bins.manage'), idParam, bins.deactivate);
router.post('/bins/:id/rotate-key', ...P('bins.manage'), idParam, bins.rotateKey);

// ---- employees ----
router.get('/employees', ...P('employees.view'), people.empList);
router.get('/employees/:id', ...P('employees.view'), idParam, people.empGet);
router.post('/employees', ...P('employees.manage'), validate(v.employee), people.empCreate);
router.put('/employees/:id', ...P('employees.manage'), idParam, validate(v.employee), people.empUpdate);
router.delete('/employees/:id', ...P('employees.manage'), idParam, people.empDeactivate);

// ---- vehicles ----
router.get('/vehicles', ...V('vehicles.view'), people.vehList);
router.get('/vehicles/:id', ...P('vehicles.view'), idParam, people.vehGet);
router.post('/vehicles', ...P('vehicles.manage'), validate(v.vehicle), people.vehCreate);
router.put('/vehicles/:id', ...P('vehicles.manage'), idParam, validate(v.vehicle), people.vehUpdate);
router.delete('/vehicles/:id', ...P('vehicles.manage'), idParam, people.vehDeactivate);
router.get('/vehicles/:id/maintenance', ...P('vehicles.view'), idParam, people.maintList);
router.post('/vehicles/:id/maintenance', ...P('vehicles.manage'), idParam, validate(v.maintenance), people.maintCreate);
router.post('/vehicles/:id/location', ...any, idParam, validate(v.vehicleLocation), people.vehLocation);
router.post('/vehicles/:id/simulate-location', ...P('vehicles.manage'), idParam, people.vehSimulate);

// ---- predictions ----
router.get('/predictions', ...P('predictions.view'), ops.predLatest);
router.get('/predictions/model/status', ...P('predictions.view'), ops.modelStatus);
router.post('/predictions/refresh', ...P('predictions.manage'), ops.predRefresh);
router.post('/predictions/train', ...P('predictions.manage'), validate(v.train), ops.predTrain);
router.get('/predictions/:binId', ...P('predictions.view'), ops.predBin);

// ---- routes ----
router.get('/routes', ...V('routes.view'), ops.routeList);
router.get('/routes/:id', ...V('routes.view'), idParam, ops.routeGet);
router.post('/routes/generate', ...P('routes.manage'), validate(v.routeGenerate), ops.routeGenerate);
router.put('/routes/:id/assign', ...P('routes.manage'), idParam, validate(v.routeAssign), ops.routeAssign);
router.delete('/routes/:id', ...P('routes.manage'), idParam, ops.routeDelete);
router.post('/routes/:id/start', ...any, authorize('employee'), idParam, ops.routeStart);
router.put('/routes/:id/stops/:stopId', ...any, authorize('employee'), validate(v.stopUpdate), ops.stopUpdate);

// ---- collections ----
router.get('/collections', ...V('collections.view'), ops.collList);
router.post('/collections', ...P('collections.manage'), validate(v.collCreate), ops.collCreate);
router.put('/collections/:id/reschedule', ...P('collections.manage'), idParam, validate(v.collReschedule), ops.collReschedule);
router.delete('/collections/:id', ...P('collections.manage'), idParam, ops.collCancel);
router.put('/collections/:id/complete', ...any, authorize('employee'), idParam, validate(v.stopUpdate), ops.collComplete);
router.post('/collections/report-issue', ...any, authorize('employee'), validate(v.issueReport), ops.reportIssue);

// ---- schedules ----
router.get('/schedules', ...V('schedules.view'), ops.schList);
router.get('/schedules/recommendations', ...P('schedules.view'), ops.schRecommend);
router.get('/schedules/time-slots', ...V('schedules.view'), ops.slotList);
router.post('/schedules/time-slots', ...P('schedules.manage'), validate(v.timeSlot), ops.slotCreate);
router.post('/schedules', ...P('schedules.manage'), validate(v.schedule), ops.schCreate);
router.put('/schedules/:id', ...P('schedules.manage'), idParam, validate(v.schedule), ops.schUpdate);
router.delete('/schedules/:id', ...P('schedules.manage'), idParam, ops.schDelete);

// ---- alerts / notifications ----
router.get('/alerts', ...P('alerts.view'), ops.alertList);
router.put('/alerts/:id', ...P('alerts.manage'), idParam, validate(v.alertUpdate), ops.alertUpdate);
router.get('/notifications', ...any, ops.notifList);
router.put('/notifications/read', ...any, ops.notifRead);
router.put('/notifications/:id/read', ...any, ops.notifRead);

// ---- reports / dashboard / settings ----
router.get('/reports', ...P('reports.view'), reports.types);
router.get('/reports/:type', ...P('reports.view'), reports.run);
router.get('/dashboard/admin', ...P('dashboard.view'), dash.admin);
router.get('/dashboard/employee', ...any, authorize('employee'), dash.employee);
router.get('/settings/public', ...any, ops.settingsPublic);
router.get('/settings', ...P('settings.manage'), ops.settingsGet);
router.put('/settings', ...P('settings.manage'), validate(v.settingsUpdate), ops.settingsPut);


// ---- users & access (administrators, or staff granted users.manage) ----
router.get('/audit-logs', ...P('users.manage'), users.auditLog);
router.get('/users/permissions', ...P('users.manage'), users.catalog);
router.get('/users', ...P('users.manage'), users.list);
router.post('/users', ...P('users.manage'), validate(v.userCreate), users.create);
router.put('/users/:id', ...P('users.manage'), idParam, validate(v.userUpdate), users.update);
router.post('/users/:id/approve', ...P('users.manage'), idParam, validate(v.userApprove), users.approve);
router.post('/users/:id/reject', ...P('users.manage'), idParam, users.reject);
router.put('/users/:id/password', ...P('users.manage'), idParam, validate(v.userPassword), users.resetPassword);

module.exports = router;
