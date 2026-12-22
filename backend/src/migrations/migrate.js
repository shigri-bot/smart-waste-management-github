/** MongoDB has no schema migrations to run: this creates collections and builds all indexes. Safe to run repeatedly. */
const { connect, mongoose } = require('../config/db');
const models = require('../models');
(async () => {
  await connect();
  for (const [name, m] of Object.entries(models.models)) { await m.createCollection().catch(() => {}); await m.syncIndexes(); console.log('ready', name); }
  await mongoose.disconnect();
})().catch((e) => { console.error('FAILED', e.message); process.exit(1); });
