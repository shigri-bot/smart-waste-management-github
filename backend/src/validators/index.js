const { z } = require('zod');
const perm = require('../utils/permissions');
const id = z.string().regex(/^[a-f\d]{24}$/i, 'Invalid id');
const optId = z.union([z.literal(''), id]).nullable().optional();
const optNum = z.coerce.number().nullable().optional();
const phone = z.string().trim().max(30).optional().nullable();

const login = z.object({ email: z.string().trim().toLowerCase().email(), password: z.string().min(1).max(128) });
const refreshBody = z.object({ refresh_token: z.string().min(20).max(200) });
const forgot = z.object({ email: z.string().trim().toLowerCase().email() });
const reset = z.object({ token: z.string().min(20), password: z.string().min(8).max(128) });
const changePassword = z.object({ currentPassword: z.string().min(1), newPassword: z.string().min(8).max(128) });
const profile = z.object({ full_name: z.string().trim().min(2).max(120), phone });

const bin = z.object({
  bin_code: z.string().trim().min(2).max(20),
  name: z.string().trim().min(2).max(120),
  location_text: z.string().trim().max(200).optional().nullable(),
  latitude: z.coerce.number().min(-90).max(90),
  longitude: z.coerce.number().min(-180).max(180),
  capacity_liters: z.coerce.number().int().positive().default(240),
  empty_distance_cm: z.coerce.number().positive().max(400).default(100),
  full_distance_cm: z.coerce.number().min(0).max(400).default(0),
  warning_threshold: z.coerce.number().int().min(1).max(99).default(75),
  full_threshold: z.coerce.number().int().min(1).max(100).default(90),
  critical_threshold: z.coerce.number().int().min(1).max(100).default(95),
  is_active: z.boolean().optional(),
  device_id: z.string().trim().max(40).optional().nullable(),
}).refine((b) => b.empty_distance_cm > b.full_distance_cm, { message: 'Empty distance must exceed full distance', path: ['empty_distance_cm'] })
  .refine((b) => b.warning_threshold < b.full_threshold && b.full_threshold <= b.critical_threshold,
    { message: 'Thresholds must satisfy warning < full <= critical', path: ['warning_threshold'] });

const sensorCreate = z.object({
  device_id: z.string().trim().min(3).max(40), bin_id: optId, vehicle_id: optId, is_simulated: z.boolean().default(false),
  device_type: z.enum(['bin_sensor', 'gps_tracker']).default('bin_sensor'),
});
const sensorData = z.object({
  deviceId: z.string().min(1).max(40),
  distance: z.coerce.number().min(2, 'below sensor minimum range').max(400, 'beyond sensor range').optional(),
  sensorError: z.boolean().optional(),                        // the node is alive but the ultrasonic sensor gave no echo
  battery: z.coerce.number().min(0).max(100).optional(),
  temperature: z.coerce.number().min(-40).max(125).optional(),
  wasteLevel: z.coerce.number().min(0).max(100).optional(),
  timestamp: z.string().datetime().optional(),
  rssi: z.coerce.number().min(-120).max(0).optional(),       // Wi-Fi signal strength in dBm
  firmware: z.string().max(30).optional(),
  uptime: z.coerce.number().min(0).optional(),               // seconds since boot
}).refine((b) => b.distance !== undefined || b.sensorError === true, { message: 'Required', path: ['distance'] });

// z.number() (not coerce): null or "" must never silently become coordinate 0.
const vehicleTelemetry = z.object({
  deviceId: z.string().min(1).max(40),
  vehicleId: z.string().max(40).optional(),                   // optional cross-check: registration number or id
  fix: z.boolean().default(true),                             // false = heartbeat without a GPS fix
  latitude: z.number().min(-90).max(90).optional(), longitude: z.number().min(-180).max(180).optional(),
  speed: z.number().min(0).max(200).optional(),               // km/h
  accuracy: z.number().min(0).max(10000).optional(),          // metres
  satellites: z.number().int().min(0).max(80).optional(), hdop: z.number().min(0).max(100).optional(),
  heading: z.number().min(0).max(360).optional(),
  timestamp: z.string().datetime().optional(),
  battery: z.number().min(0).max(100).optional(), rssi: z.number().min(-130).max(0).optional(),
  firmware: z.string().max(30).optional(), uptime: z.number().min(0).optional(),
}).refine((b) => !b.fix || (b.latitude !== undefined && b.longitude !== undefined), { message: 'latitude and longitude are required when fix is true', path: ['latitude'] })
  .refine((b) => !b.fix || !(b.latitude === 0 && b.longitude === 0), { message: '0,0 means the GPS has no fix', path: ['latitude'] });

const employee = z.object({
  full_name: z.string().trim().min(2).max(120), email: z.string().trim().toLowerCase().email(),
  password: z.string().min(8).max(128).optional(), phone,
  employee_code: z.string().trim().min(2).max(20), address: z.string().trim().max(300).optional().nullable(),
  shift: z.enum(['morning', 'evening', 'night']).default('morning'),
  vehicle_id: optId, status: z.enum(['active', 'inactive', 'on_leave']).default('active'),
});
const vehicle = z.object({
  reg_number: z.string().trim().min(3).max(30), vehicle_type: z.string().trim().min(2).max(50),
  capacity_liters: z.coerce.number().int().positive(),
  status: z.enum(['available', 'assigned', 'on_route', 'maintenance', 'inactive']).default('available'),
  notes: z.string().max(500).optional().nullable(),
});
const vehicleLocation = z.object({ latitude: z.coerce.number().min(-90).max(90), longitude: z.coerce.number().min(-180).max(180), accuracy: z.coerce.number().min(0).optional() });

const schedule = z.object({
  collection_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), time_slot_id: optId,
  employee_id: optId, vehicle_id: optId, route_id: optId,
  notes: z.string().max(500).optional().nullable(),
});
const timeSlot = z.object({ label: z.string().trim().min(2).max(40), start_time: z.string().regex(/^\d{2}:\d{2}/), end_time: z.string().regex(/^\d{2}:\d{2}/) });

const routeGenerate = z.object({
  min_level: z.coerce.number().min(0).max(100).optional(),
  include_predicted_hours: z.coerce.number().min(0).max(24).optional(),
  vehicle_ids: z.array(id).optional(),
});
const routeAssign = z.object({ vehicle_id: id, employee_id: id });
const stopUpdate = z.object({ status: z.enum(['collected', 'failed']), notes: z.string().max(500).optional().nullable() });
const issueReport = z.object({ bin_id: id, issue: z.enum(['inaccessible', 'damaged', 'blocked', 'other']), notes: z.string().max(500).optional().nullable() });
const alertUpdate = z.object({ status: z.enum(['acknowledged', 'resolved']) });
const settingsUpdate = z.record(z.string().max(60), z.union([z.string(), z.number(), z.boolean()]).transform(String));
const train = z.object({ include_simulated: z.boolean().default(false) });

const permList = z.array(z.string().refine((p) => perm.ALL.includes(p), { message: 'Unknown permission' })).max(64);
const role = z.enum(perm.ROLES);
const register = z.object({
  full_name: z.string().trim().min(2).max(120), email: z.string().trim().toLowerCase().email(),
  phone: z.string().trim().max(30).optional().nullable(), password: z.string().min(8).max(128),
  message: z.string().trim().max(300).optional().nullable(),
});
const userCreate = z.object({
  full_name: z.string().trim().min(2).max(120), email: z.string().trim().toLowerCase().email(), phone: z.string().trim().max(30).optional().nullable(),
  password: z.string().min(8).max(128), role, permissions: permList.optional(),
});
const userUpdate = z.object({
  full_name: z.string().trim().min(2).max(120).optional(), phone: z.string().trim().max(30).optional().nullable(),
  role: role.optional(), permissions: permList.optional(), is_active: z.boolean().optional(),
});
const userApprove = z.object({ role, permissions: permList.optional() });
const userPassword = z.object({ password: z.string().min(8).max(128) });

const collCreate = z.object({ bin_id: id, employee_id: optId, vehicle_id: optId, scheduled_for: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().nullable(), notes: z.string().max(500).optional().nullable() });
const collReschedule = z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), notes: z.string().max(500).optional().nullable() });
const maintenance = z.object({
  kind: z.enum(['service', 'repair', 'inspection', 'other']).default('service'), description: z.string().trim().min(3).max(500),
  cost: z.coerce.number().min(0).max(1e9).optional(), performed_on: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), next_due_on: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().nullable(),
  set_status: z.enum(['available', 'maintenance', 'inactive']).optional(),
});
const sensorToggle = z.object({ is_active: z.boolean().optional(), bin_id: optId, vehicle_id: optId });

module.exports = { vehicleTelemetry, refreshBody, collCreate, collReschedule, maintenance, sensorToggle, register, userCreate, userUpdate, userApprove, userPassword, id, login, forgot, reset, changePassword, profile, bin, sensorCreate, sensorData, employee, vehicle, vehicleLocation,
  schedule, timeSlot, routeGenerate, routeAssign, stopUpdate, issueReport, alertUpdate, settingsUpdate, train, optNum };
