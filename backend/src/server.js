const http = require('http');
const cfg = require('./config/env');
const { connect, mongoose } = require('./config/db');
const app = require('./app');
const sockets = require('./sockets');
const jobs = require('./jobs');
const mqttService = require('./services/mqttService');
const logger = require('./utils/logger');

(async () => {
  try { await connect(); } catch (e) { logger.error('Cannot connect to MongoDB:', e.message); process.exit(1); }
  require('./models'); // register schemas
  await mongoose.syncIndexes().catch((e) => logger.warn('index sync:', e.message));
  const server = http.createServer(app);
  sockets.init(server);
  server.listen(cfg.port, () => {
    logger.info(`API listening on :${cfg.port}  (docs: /api/docs)`);
    jobs.start();
    mqttService.start();
  });
  const shutdown = () => server.close(() => mongoose.disconnect().then(() => process.exit(0)));
  process.on('SIGINT', shutdown); process.on('SIGTERM', shutdown);
})();
