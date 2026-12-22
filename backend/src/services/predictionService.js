const { Bin, SensorReading, AiPrediction } = require('../models');
const ai = require('./aiClient');
const { getSettings } = require('../utils/settings');

/** Ask the AI service about every active bin and persist the answers (real ML or labelled baseline). */
async function refreshAll() {
  const bins = await Bin.find({ is_active: true, waste_level: { $ne: null }, status: { $ne: 'offline' } }).lean();
  if (!bins.length) return { count: 0 };
  const since = new Date(Date.now() - 48 * 3600_000);
  const items = [];
  for (const b of bins) {
    const rows = await SensorReading.find({ bin_id: b._id, recorded_at: { $gt: since } }).sort({ recorded_at: 1 }).select('recorded_at waste_level').lean();
    items.push({ bin_id: String(b._id), current_level: Number(b.waste_level), full_threshold: b.full_threshold,
      readings: rows.map((r) => ({ t: r.recorded_at, level: r.waste_level })) });
  }
  const out = await ai.predict({ bins: items, now: new Date().toISOString() });
  await AiPrediction.insertMany(out.predictions.map((p) => ({
    bin_id: p.bin_id, method: p.method, current_level: p.current_level, horizons: p.horizons, hours_until_full: p.hours_until_full ?? null,
    confidence: p.confidence, error_margin: p.error_margin ?? null, model_version: p.model_version, trained_on_simulated: !!p.trained_on_simulated, note: p.note || null })));
  return { count: out.predictions.length, model: out.model };
}

async function trainFromDb(includeSimulated) {
  const q = includeSimulated ? {} : { is_simulated: false };
  const rows = await SensorReading.find(q).sort({ bin_id: 1, recorded_at: 1 }).select('bin_id recorded_at waste_level is_simulated').lean();
  const settings = await getSettings();
  return ai.train({
    include_simulated: includeSimulated, min_samples: Number(settings.train_min_samples),
    readings: rows.map((r) => ({ bin_id: String(r.bin_id), t: r.recorded_at, level: r.waste_level, simulated: r.is_simulated })),
  });
}

/** Latest prediction per active bin, joined with bin name/code. */
async function latestPerBin() {
  const latest = await AiPrediction.aggregate([{ $sort: { created_at: -1 } }, { $group: { _id: '$bin_id', doc: { $first: '$$ROOT' } } }, { $replaceRoot: { newRoot: '$doc' } }]);
  const bins = await Bin.find({ _id: { $in: latest.map((p) => p.bin_id) }, is_active: true }).select('bin_code name location_text').lean();
  const map = new Map(bins.map((b) => [String(b._id), b]));
  return latest.filter((p) => map.has(String(p.bin_id))).map((p) => { const b = map.get(String(p.bin_id)); return { ...p, bin_code: b.bin_code, name: b.name, location_text: b.location_text }; });
}
module.exports = { refreshAll, trainFromDb, latestPerBin };
