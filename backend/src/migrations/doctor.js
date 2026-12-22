/**
 * Preflight check: `npm run doctor` (in backend/). Verifies configuration and every dependency the app needs and says
 * exactly what to fix. Safe to run any time; changes nothing.
 */
try { require('dotenv').config(); } catch { /* reported below as a missing package */ }
const net = require('net');
const line = (ok, msg, fix) => console.log(`${ok === true ? '  OK  ' : ok === 'warn' ? ' WARN ' : ' FAIL '} ${msg}${ok !== true && fix ? `\n         -> ${fix}` : ''}`);
let failed = 0;
const check = (ok, msg, fix) => { if (ok === false) failed++; line(ok, msg, fix); };

(async () => {
  console.log('Smart Waste doctor\n');
  const major = Number(process.versions.node.split('.')[0]);
  check(major >= 18, `Node ${process.versions.node}`, 'Install Node 18 or newer');
  check(!!process.env.MONGODB_URI, 'MONGODB_URI is set', 'Copy backend/.env.example to backend/.env and set MONGODB_URI');
  const secret = process.env.JWT_SECRET || '';
  check(secret.length >= 32 ? true : secret ? 'warn' : false, `JWT_SECRET ${secret ? `is ${secret.length} chars` : 'is missing'}`, 'Use 32+ random chars: node -e "console.log(require(\'crypto\').randomBytes(48).toString(\'hex\'))"');
  const { parseDuration, cleanValue } = require('../utils/envParse');
  const exp = parseDuration(process.env.JWT_EXPIRES_IN, '15m');
  check(exp.ok ? true : 'warn', `JWT_EXPIRES_IN ${exp.ok ? `= ${exp.value}` : `"${exp.raw}" is invalid (will fall back to 15m)`}`, 'Set JWT_EXPIRES_IN=15m on its own line with no trailing comment');
  check(process.env.AI_SERVICE_KEY ? true : 'warn', `AI_SERVICE_KEY ${process.env.AI_SERVICE_KEY ? 'is set' : 'is not set'}`, 'Set the same key in backend/.env and ai-service/.env');

  for (const mod of ['express', 'mongoose', 'zod', 'bcryptjs', 'jsonwebtoken', 'socket.io']) {
    try { require.resolve(mod); line(true, `package ${mod} installed`); } catch { check(false, `package ${mod} missing`, 'Run: npm install (in backend/)'); }
  }

  if (process.env.MONGODB_URI && failed === 0) {
    const mongoose = require('mongoose');
    try {
      await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 5000 });
      line(true, 'MongoDB reachable');
      const models = require('../models');
      const users = await models.User.countDocuments();
      check(users > 0 ? true : 'warn', `${users} user(s) in the database`, 'Empty database: run  npm run seed');
      const admins = await models.User.countDocuments({ role: 'admin', is_active: true });
      check(admins > 0 ? true : 'warn', `${admins} active administrator(s)`, 'Run npm run seed, or create one directly in the database');
      const bins = await models.Bin.countDocuments();
      line(bins > 0 ? true : 'warn', `${bins} bin(s), ${await models.SensorReading.countDocuments()} reading(s)`);
      await mongoose.disconnect();
    } catch (e) { check(false, `MongoDB not reachable: ${e.message}`, 'Start mongod (or `docker compose up -d db`) and check MONGODB_URI'); }
  }

  const ai = process.env.AI_SERVICE_URL || 'http://localhost:8000';
  try {
    const r = await fetch(`${ai}/health`, { signal: AbortSignal.timeout(3000) });
    line(r.ok ? true : 'warn', `AI service ${r.ok ? 'reachable' : `answered ${r.status}`} at ${ai}`);
  } catch { line('warn', `AI service not reachable at ${ai} (predictions will show "AI service unavailable")`, 'cd ai-service && python run.py'); }

  const port = Number(process.env.PORT) || 5000;
  await new Promise((resolve) => { const s = net.createServer().once('error', () => { check(false, `port ${port} is already in use`, 'Stop the other process or change PORT'); resolve(); }).once('listening', () => s.close(resolve)).listen(port); });
  console.log(failed ? `\n${failed} problem(s) to fix before starting.` : '\nAll required checks passed.');
  process.exit(failed ? 1 : 0);
})();
