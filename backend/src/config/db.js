const mongoose = require('mongoose');
const cfg = require('./env');
const logger = require('../utils/logger');

mongoose.set('strictQuery', true);
async function connect() {
  await mongoose.connect(cfg.mongoUri, { serverSelectionTimeoutMS: 8000 });
  logger.info('MongoDB connected');
}
module.exports = { mongoose, connect };
