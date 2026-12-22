const { Bin, Sensor, WasteCollection, SensorReading } = require('../models');
const ai = require('../services/aiClient');
const { getSettings } = require('../utils/settings');
const alertService = require('../services/alertService');
const predictionService = require('../services/predictionService');
const sockets = require('../sockets');
const logger = require('../utils/logger');

async function checkOffline() {
  const s = await getSettings();
  const cutoff = new Date(Date.now() - Number(s.offline_minutes) * 60_000);
  const sensors = await Sensor.find({ is_active: true, bin_id: { $ne: null } }).select('bin_id created_at').lean();
  const bins = await Bin.find({ _id: { $in: sensors.map((x) => x.bin_id) }, is_active: true, status: { $ne: 'offline' } }).lean();
  const created = new Map(sensors.map((x) => [String(x.bin_id), x.created_at]));
  for (const b of bins) {
    if ((b.last_reading_at || created.get(String(b._id)) || new Date(0)) >= cutoff) continue;
    await Bin.updateOne({ _id: b._id }, { status: 'offline' });
    sockets.broadcast('bin:update', { id: String(b._id), bin_code: b.bin_code, name: b.name, waste_level: b.waste_level, status: 'offline' });
    await alertService.raise({ type: 'sensor_offline', binId: b._id, level: b.waste_level, message: `${b.name} has not reported for over ${s.offline_minutes} minutes.` });
  }
}
async function checkOverdue() {
  const s = await getSettings();
  const cutoff = new Date(Date.now() - Number(s.overdue_hours) * 3600_000);
  const open = await WasteCollection.find({ status: { $in: ['assigned', 'in_progress'] }, created_at: { $lt: cutoff } }).select('bin_id').lean();
  const ids = [...new Set(open.map((o) => String(o.bin_id)))];
  const bins = await Bin.find({ _id: { $in: ids } }).select('name').lean();
  for (const b of bins) await alertService.raise({ type: 'collection_overdue', binId: b._id, message: `Collection for ${b.name} is overdue (over ${s.overdue_hours} h).` });
}
/**
 * Retrain when enough NEW hardware data has accumulated (never silently on simulated data).
 * Runs hourly; trains if there is no model yet, or the model is older than retrain_every_hours AND at least
 * retrain_min_new_readings real readings arrived since it was trained. The AI service itself refuses to train on too little data.
 */
async function autoRetrain() {
  const s = await getSettings();
  if (s.auto_retrain !== 'true') return;
  const status = await ai.status().catch(() => null);
  if (!status) return; // AI service down: try again next hour
  const real = await SensorReading.countDocuments({ is_simulated: false });
  if (!status.trained) { if (real >= Number(s.retrain_min_new_readings)) await run('first model'); return; }
  const ageH = (Date.now() - new Date(status.trained_at).getTime()) / 3600_000;
  if (ageH < Number(s.retrain_every_hours)) return;
  const fresh = await SensorReading.countDocuments({ is_simulated: false, recorded_at: { $gt: new Date(status.trained_at) } });
  if (fresh >= Number(s.retrain_min_new_readings)) await run(`${fresh} new readings`);
  async function run(why) {
    const r = await predictionService.trainFromDb(false);
    logger.info(`auto-retrain (${why}): ${r.trained ? `new model ${r.version}, MAE ${r.mae}, RMSE ${r.rmse}` : r.reason}`);
  }
}
const safe = (name, fn) => async () => { try { await fn(); } catch (e) { logger.warn(`job ${name} failed:`, e.message); } };

function start() {
  setInterval(safe('offline', checkOffline), 60_000);
  setInterval(safe('overdue', checkOverdue), 10 * 60_000);
  // AI service may be down; the failure is logged and the dashboard simply shows older predictions.
  setInterval(safe('predictions', predictionService.refreshAll), 15 * 60_000);
  setTimeout(safe('predictions', predictionService.refreshAll), 15_000);
  setInterval(safe('auto-retrain', autoRetrain), 60 * 60_000);
}
module.exports = { start, checkOffline, checkOverdue, autoRetrain };
