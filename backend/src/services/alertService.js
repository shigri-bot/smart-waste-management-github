const { Alert, Bin } = require('../models');
const { getSettings } = require('../utils/settings');
const { dispatchAlert } = require('./notifyService');
const sockets = require('../sockets');

const LEVEL_TYPES = { nearly_full: 'warning', full: 'full', critical: 'critical' };
const PRIORITY = { warning: 'medium', full: 'high', critical: 'critical', sensor_offline: 'high', collection_overdue: 'high',
  vehicle_unavailable: 'medium', bin_issue: 'high', system: 'low' };
const RANK = { warning: 1, full: 2, critical: 3 };

/**
 * Raise an alert unless an identical one is already open (alert-state tracking).
 * Notification channels fire only when the cooldown has passed since the last notification for that bin/type.
 */
async function raise({ type, binId = null, vehicleId = null, message, level = null }) {
  const settings = await getSettings();
  const cooldownMs = Number(settings.alert_cooldown_minutes) * 60_000;
  let alert = await Alert.findOne({ status: { $ne: 'resolved' }, type, bin_id: binId, vehicle_id: vehicleId }).sort({ _id: -1 }).lean();
  let created = false;
  if (!alert) {
    alert = (await Alert.create({ bin_id: binId, vehicle_id: vehicleId, type, priority: PRIORITY[type], message, waste_level: level })).toObject();
    created = true;
  }
  const last = alert.last_notified_at ? Date.now() - new Date(alert.last_notified_at).getTime() : Infinity;
  if (created || last > cooldownMs) {
    const bin = binId ? await Bin.findById(binId).lean() : null;
    await dispatchAlert(alert, bin).catch(() => {});
  }
  if (created) sockets.emit('admins', 'alert:new', JSON.parse(JSON.stringify({ ...alert, id: String(alert._id) })));
  return alert;
}

/** Called after every accepted reading with the bin's new state. */
async function evaluateBin(bin, newStatus, level) {
  const type = LEVEL_TYPES[newStatus];
  if (type) {
    // Escalation: resolve lower open level alerts so only the highest state stays open.
    const lower = Object.keys(RANK).filter((t) => RANK[t] < RANK[type]);
    if (lower.length) await Alert.updateMany({ bin_id: bin._id, status: { $ne: 'resolved' }, type: { $in: lower } }, { status: 'resolved', resolved_at: new Date() });
    await raise({ type, binId: bin._id, level, message: `${bin.name} is ${newStatus.replace('_', ' ')} (${level}%).` });
  } else {
    await resolveForBin(bin._id, ['warning', 'full', 'critical']);
  }
  await resolveForBin(bin._id, ['sensor_offline']); // sensor is talking again
}

async function resolveForBin(binId, types) {
  const open = await Alert.find({ bin_id: binId, status: { $ne: 'resolved' }, type: { $in: types } }).select('_id').lean();
  if (!open.length) return;
  await Alert.updateMany({ _id: { $in: open.map((a) => a._id) } }, { status: 'resolved', resolved_at: new Date() });
  sockets.emit('admins', 'alert:resolved', { ids: open.map((a) => String(a._id)) });
}
module.exports = { raise, evaluateBin, resolveForBin };
