const { Setting } = require('../models');
const DEFAULTS = {
  alert_cooldown_minutes: '60', offline_minutes: '15', overdue_hours: '12', notify_sms: 'true', notify_email: 'true',
  depot_name: 'Municipal Depot, Islamabad', depot_lat: '33.6844', depot_lng: '73.0479',
  route_min_level: '70', route_predict_hours: '3', avg_speed_kmh: '25', minutes_per_stop: '4', road_factor: '1.3', train_min_samples: '300', route_engine: 'heuristic', auto_retrain: 'true', retrain_every_hours: '24', retrain_min_new_readings: '200',
  gps_offline_seconds: '120', moving_speed_kmh: '3', idle_alert_minutes: '20', gps_retention_days: '30', telemetry_retention_days: '90',
};
async function getSettings() {
  const rows = await Setting.find().lean();
  const out = { ...DEFAULTS };
  rows.forEach((r) => { out[r.key] = r.value; });
  return out;
}
module.exports = { getSettings, DEFAULTS };
