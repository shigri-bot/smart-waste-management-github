require('dotenv').config();
const { cleanValue, parseDuration, parsePositive } = require('../utils/envParse');
// Tolerate stray whitespace / trailing '# comments' that some editors and tools leave in .env values.
for (const k of ['MONGODB_URI', 'JWT_SECRET', 'JWT_EXPIRES_IN', 'REFRESH_TOKEN_DAYS', 'PORT', 'AI_SERVICE_URL', 'AI_SERVICE_KEY', 'CLIENT_ORIGIN', 'APP_TIMEZONE']) {
  if (k === 'JWT_SECRET' || k === 'MONGODB_URI') { if (process.env[k]) process.env[k] = process.env[k].trim(); } else if (process.env[k] !== undefined) { const c = cleanValue(process.env[k]); if (c === undefined) delete process.env[k]; else process.env[k] = c; }
}
const expiry = parseDuration(process.env.JWT_EXPIRES_IN, '15m');
if (!expiry.ok) console.warn(`JWT_EXPIRES_IN "${expiry.raw}" is not a valid duration (use e.g. 15m, 1h, 7d). Using 15m.`);
const required = ['MONGODB_URI', 'JWT_SECRET'];
for (const k of required) {
  if (!process.env[k]) {
    console.error(`Missing required environment variable ${k}. Copy .env.example to .env.`);
    process.exit(1);
  }
}
if (process.env.NODE_ENV === 'production' && process.env.JWT_SECRET.length < 32) {
  console.error('JWT_SECRET must be at least 32 characters in production.');
  process.exit(1);
}
module.exports = {
  env: process.env.NODE_ENV || 'development',
  port: parsePositive(process.env.PORT, 5000),
  clientOrigin: process.env.CLIENT_ORIGIN || 'http://localhost:5173',
  mongoUri: process.env.MONGODB_URI,
  timezone: process.env.APP_TIMEZONE || 'Asia/Karachi',
  mqtt: { url: process.env.MQTT_URL, username: process.env.MQTT_USERNAME, password: process.env.MQTT_PASSWORD, prefix: process.env.MQTT_TOPIC_PREFIX || 'smartwaste' },
  jwtSecret: process.env.JWT_SECRET,
  jwtExpiresIn: expiry.value,
  refreshDays: parsePositive(process.env.REFRESH_TOKEN_DAYS, 7),
  ai: { url: process.env.AI_SERVICE_URL || 'http://localhost:8000', key: process.env.AI_SERVICE_KEY || '' },
  twilio: {
    sid: process.env.TWILIO_ACCOUNT_SID, token: process.env.TWILIO_AUTH_TOKEN, from: process.env.TWILIO_FROM_NUMBER,
  },
  smtp: {
    host: process.env.SMTP_HOST, port: Number(process.env.SMTP_PORT) || 587,
    user: process.env.SMTP_USER, pass: process.env.SMTP_PASS,
    from: process.env.EMAIL_FROM || 'Smart Waste <no-reply@smartwaste.pk>',
  },
};
