/**
 * Mongoose models. Field names are snake_case so API responses keep a stable shape.
 * Foreign keys are ObjectId refs named <thing>_id. Route stops are embedded in their Route.
 * Multi-document transactions are not used (works on a standalone mongod); writes that touch several
 * documents are ordered and idempotent instead.
 */
const mongoose = require('mongoose');
const { Schema } = mongoose;
const oid = Schema.Types.ObjectId;
const ref = (to, extra = {}) => ({ type: oid, ref: to, ...extra });
const opts = { timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' }, versionKey: false };
const mk = (name, def, o = opts) => mongoose.models[name] || mongoose.model(name, new Schema(def, o));
const num = (extra = {}) => ({ type: Number, ...extra });

const User = mk('User', {
  email: { type: String, required: true, unique: true, lowercase: true, trim: true },
  password_hash: { type: String, required: true, select: false },
  role: { type: String, enum: ['admin', 'supervisor', 'viewer', 'employee'], required: true },
  full_name: { type: String, required: true, trim: true },
  phone: String,
  is_active: { type: Boolean, default: true },
  approval_status: { type: String, enum: ['pending', 'approved', 'rejected'], default: 'approved' },
  permissions: { type: [String], default: [] },
  last_login_at: Date,
  created_by: ref('User'),
  reset_token_hash: { type: String, select: false },
  reset_expires: { type: Date, select: false },
});
const Admin = mk('Admin', { user_id: ref('User', { required: true, unique: true }), department: { type: String, default: 'Operations' } });
const Vehicle = mk('Vehicle', {
  reg_number: { type: String, required: true, unique: true, trim: true },
  vehicle_type: { type: String, default: 'Compactor truck' },
  capacity_liters: num({ required: true, min: 1, default: 6000 }),
  status: { type: String, enum: ['available', 'assigned', 'on_route', 'maintenance', 'inactive'], default: 'available' },
  last_lat: Number, last_lng: Number, last_location_at: Date,
  location_source: { type: String, enum: ['hardware', 'gps', 'simulated'] }, // hardware = tracker, gps = driver's phone
  last_speed_kmh: Number, last_accuracy_m: Number, last_satellites: Number, last_hdop: Number, last_heading: Number,
  last_fix: Boolean, last_seen_at: Date, last_moved_at: Date,
  notes: String,
});
const Employee = mk('Employee', {
  user_id: ref('User', { required: true, unique: true }),
  employee_code: { type: String, required: true, unique: true, trim: true },
  address: String,
  shift: { type: String, enum: ['morning', 'evening', 'night'], default: 'morning' },
  vehicle_id: ref('Vehicle', { default: null }),
  status: { type: String, enum: ['active', 'inactive', 'on_leave'], default: 'active' },
});
const Bin = mk('Bin', {
  bin_code: { type: String, required: true, unique: true, trim: true },
  name: { type: String, required: true, trim: true },
  location_text: String,
  latitude: num({ required: true, min: -90, max: 90 }), longitude: num({ required: true, min: -180, max: 180 }),
  capacity_liters: num({ default: 240, min: 1 }),
  empty_distance_cm: num({ default: 100 }), full_distance_cm: num({ default: 0 }),
  warning_threshold: num({ default: 75 }), full_threshold: num({ default: 90 }), critical_threshold: num({ default: 95 }),
  waste_level: { type: Number, default: null },
  status: { type: String, enum: ['low', 'normal', 'half', 'nearly_full', 'full', 'critical', 'offline'], default: 'offline' },
  last_reading_at: Date, last_collected_at: Date,
  is_active: { type: Boolean, default: true },
});
Bin.schema.index({ is_active: 1, status: 1 });
const Sensor = mk('Sensor', {
  device_id: { type: String, required: true, unique: true, trim: true },
  bin_id: ref('Bin'),
  api_key_hash: { type: String, required: true },
  is_simulated: { type: Boolean, default: false },
  firmware: String, last_seen_at: Date, last_rssi: Number, last_uptime_s: Number,
  is_active: { type: Boolean, default: true },
  // One collection for every IoT device. Older documents have no device_type and are bin sensors.
  device_type: { type: String, enum: ['bin_sensor', 'gps_tracker'], default: 'bin_sensor' },
  vehicle_id: ref('Vehicle'), online: { type: Boolean, default: false }, last_battery_pct: Number, last_temperature_c: Number,
});
// one device per bin / vehicle; unassigned devices are allowed
Sensor.schema.index({ bin_id: 1 }, { unique: true, partialFilterExpression: { bin_id: { $type: 'objectId' } } });
Sensor.schema.index({ vehicle_id: 1 }, { unique: true, partialFilterExpression: { vehicle_id: { $type: 'objectId' } } });
const SensorReading = mk('SensorReading', {
  bin_id: ref('Bin', { required: true }), sensor_id: ref('Sensor'),
  distance_cm: num({ required: true }), waste_level: num({ required: true, min: 0, max: 100 }),
  device_timestamp: Date, recorded_at: { type: Date, default: Date.now }, is_simulated: { type: Boolean, default: false },
}, { versionKey: false });
SensorReading.schema.index({ bin_id: 1, recorded_at: -1 });
SensorReading.schema.index({ recorded_at: -1 });
const AiPrediction = mk('AiPrediction', {
  bin_id: ref('Bin', { required: true }), created_at: { type: Date, default: Date.now },
  method: { type: String, enum: ['ml_model', 'baseline'], required: true }, current_level: num({ required: true }),
  horizons: [{ _id: false, hours: Number, level: Number }], hours_until_full: { type: Number, default: null },
  confidence: { type: String, enum: ['low', 'medium', 'high'], required: true }, error_margin: { type: Number, default: null },
  model_version: String, trained_on_simulated: { type: Boolean, default: false }, note: String,
}, { versionKey: false });
AiPrediction.schema.index({ bin_id: 1, created_at: -1 });
const TimeSlot = mk('TimeSlot', { label: { type: String, required: true }, start_time: { type: String, required: true }, end_time: { type: String, required: true } });
const Route = mk('Route', {
  name: { type: String, required: true },
  vehicle_id: ref('Vehicle', { default: null }), employee_id: ref('Employee', { default: null }),
  status: { type: String, enum: ['draft', 'assigned', 'in_progress', 'completed', 'cancelled'], default: 'draft' },
  algorithm: { type: String, default: 'cheapest-insertion+2opt' },
  total_distance_km: Number, est_duration_min: Number, est_load_liters: Number,
  created_by: ref('User'), started_at: Date, completed_at: Date,
  // GPS-derived tracking. total_distance_km above is the planned ESTIMATE; actual_distance_km is measured from fixes.
  actual_distance_km: { type: Number, default: 0 }, gps_points: { type: Number, default: 0 }, track_sources: { type: [String], default: [] },
  track_last: { lat: Number, lng: Number, at: Date },
  stops: [{ bin_id: ref('Bin', { required: true }), stop_order: Number, leg_distance_km: Number, status: { type: String, enum: ['pending', 'collected', 'failed'], default: 'pending' } }],
});
Route.schema.index({ employee_id: 1, status: 1 });
const Schedule = mk('Schedule', {
  collection_date: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
  time_slot_id: ref('TimeSlot', { default: null }), employee_id: ref('Employee', { default: null }),
  vehicle_id: ref('Vehicle', { default: null }), route_id: ref('Route', { default: null }), notes: String,
});
Schedule.schema.index({ collection_date: 1 });
const WasteCollection = mk('WasteCollection', {
  bin_id: ref('Bin', { required: true }), employee_id: ref('Employee', { default: null }), vehicle_id: ref('Vehicle', { default: null }),
  schedule_id: ref('Schedule', { default: null }), route_id: ref('Route', { default: null }), route_stop_id: { type: oid, default: null },
  status: { type: String, enum: ['pending', 'assigned', 'in_progress', 'collected', 'failed', 'rescheduled'], default: 'pending' },
  level_before: { type: Number, default: null }, collected_at: Date, scheduled_for: String, rescheduled_to: String, notes: String,
});
WasteCollection.schema.index({ status: 1, created_at: -1 });
WasteCollection.schema.index({ employee_id: 1, status: 1 });
WasteCollection.schema.index({ route_stop_id: 1 });
const Alert = mk('Alert', {
  bin_id: ref('Bin', { default: null }), vehicle_id: ref('Vehicle', { default: null }),
  type: { type: String, enum: ['warning', 'full', 'critical', 'sensor_offline', 'collection_overdue', 'vehicle_unavailable', 'bin_issue', 'system', 'gps_offline', 'maintenance_due', 'route_problem'], required: true },
  priority: { type: String, enum: ['low', 'medium', 'high', 'critical'], required: true },
  message: { type: String, required: true }, waste_level: { type: Number, default: null },
  status: { type: String, enum: ['open', 'acknowledged', 'resolved'], default: 'open' },
  last_notified_at: Date, resolved_at: Date,
});
Alert.schema.index({ status: 1, bin_id: 1, type: 1 });
const Notification = mk('Notification', {
  alert_id: ref('Alert'), user_id: ref('User'),
  channel: { type: String, enum: ['in_app', 'sms', 'email'], required: true },
  status: { type: String, enum: ['pending', 'sent', 'failed', 'skipped'], default: 'pending' }, detail: String, read_at: Date,
});
Notification.schema.index({ user_id: 1, channel: 1, read_at: 1 });
Notification.schema.index({ alert_id: 1 });
// Opaque, rotating refresh tokens (only the SHA-256 hash is stored). Documents expire automatically via a TTL index.
const RefreshToken = mk('RefreshToken', {
  user_id: ref('User', { required: true }), token_hash: { type: String, required: true, unique: true },
  expires_at: { type: Date, required: true }, revoked_at: Date, replaced_by: String, user_agent: String,
});
RefreshToken.schema.index({ expires_at: 1 }, { expireAfterSeconds: 0 });
RefreshToken.schema.index({ user_id: 1 });
const Report = mk('Report', { report_type: String, params: Schema.Types.Mixed, generated_by: ref('User') });
const Setting = mk('Setting', { key: { type: String, required: true, unique: true }, value: { type: String, required: true } });
const AuditLog = mk('AuditLog', { user_id: ref('User'), action: { type: String, required: true }, entity: String, entity_id: String, detail: Schema.Types.Mixed });
AuditLog.schema.index({ created_at: -1 });
const MaintenanceLog = mk('MaintenanceLog', {
  vehicle_id: ref('Vehicle', { required: true }),
  kind: { type: String, enum: ['service', 'repair', 'inspection', 'other'], default: 'service' },
  description: { type: String, required: true, maxlength: 500 }, cost: { type: Number, min: 0, default: 0 },
  performed_on: { type: String, match: /^\d{4}-\d{2}-\d{2}$/ }, next_due_on: { type: String, match: /^\d{4}-\d{2}-\d{2}$/ },
  created_by: ref('User'),
});
MaintenanceLog.schema.index({ vehicle_id: 1, performed_on: -1 });

// One document per GPS fix (never an unbounded array on the vehicle). expires_at drives the retention policy.
const VehiclePosition = mk('VehiclePosition', {
  vehicle_id: ref('Vehicle', { required: true }), sensor_id: ref('Sensor'), route_id: ref('Route', { default: null }),
  location: { type: { type: String, enum: ['Point'], default: 'Point' }, coordinates: { type: [Number], required: true } }, // [lng, lat]
  speed_kmh: Number, accuracy_m: Number, satellites: Number, hdop: Number, heading: Number,
  source: { type: String, enum: ['hardware', 'gps', 'simulated'], required: true },
  recorded_at: { type: Date, required: true }, received_at: { type: Date, default: Date.now }, expires_at: Date,
}, { versionKey: false });
VehiclePosition.schema.index({ vehicle_id: 1, recorded_at: -1 });
VehiclePosition.schema.index({ route_id: 1, recorded_at: 1 });
VehiclePosition.schema.index({ location: '2dsphere' });
VehiclePosition.schema.index({ expires_at: 1 }, { expireAfterSeconds: 0 });
// Connection / management history of a device, and sampled telemetry. Both expire automatically.
const DeviceEvent = mk('DeviceEvent', {
  sensor_id: ref('Sensor', { required: true }), event: { type: String, required: true }, detail: String,
  at: { type: Date, default: Date.now }, expires_at: Date,
}, { versionKey: false });
DeviceEvent.schema.index({ sensor_id: 1, at: -1 });
DeviceEvent.schema.index({ expires_at: 1 }, { expireAfterSeconds: 0 });
const DeviceTelemetry = mk('DeviceTelemetry', {
  sensor_id: ref('Sensor', { required: true }), at: { type: Date, default: Date.now }, rssi: Number, battery_pct: Number,
  temperature_c: Number, uptime_s: Number, firmware: String, expires_at: Date,
}, { versionKey: false });
DeviceTelemetry.schema.index({ sensor_id: 1, at: -1 });
DeviceTelemetry.schema.index({ expires_at: 1 }, { expireAfterSeconds: 0 });

const models = { VehiclePosition, DeviceEvent, DeviceTelemetry, User, Admin, Vehicle, Employee, Bin, Sensor, SensorReading, AiPrediction, TimeSlot, Route, Schedule, WasteCollection, Alert, Notification, Report, Setting, AuditLog, MaintenanceLog, RefreshToken };
module.exports = { ...models, models, mongoose };
