const cfg = require('../config/env');
const { User, Notification, Alert } = require('../models');
const logger = require('../utils/logger');
const { getSettings } = require('../utils/settings');
const sockets = require('../sockets');

let twilioClient = null, mailer = null;
function getTwilio() {
  if (!cfg.twilio.sid || !cfg.twilio.token || !cfg.twilio.from) return null;
  if (!twilioClient) twilioClient = require('twilio')(cfg.twilio.sid, cfg.twilio.token);
  return twilioClient;
}
function getMailer() {
  if (!cfg.smtp.host) return null;
  if (!mailer) mailer = require('nodemailer').createTransport({
    host: cfg.smtp.host, port: cfg.smtp.port, secure: cfg.smtp.port === 465,
    auth: cfg.smtp.user ? { user: cfg.smtp.user, pass: cfg.smtp.pass } : undefined,
  });
  return mailer;
}
const log = (alertId, userId, channel, status, detail) => Notification.create({ alert_id: alertId, user_id: userId, channel, status, detail });

function formatAlert(a, bin) {
  return `[${String(a.priority).toUpperCase()}] ${a.message}` +
    (bin ? ` | Bin ${bin.bin_code}, ${bin.location_text || bin.name}` : '') +
    (a.waste_level != null ? ` | Level ${a.waste_level}%` : '') + ` | Alert #${a.id}`;
}

/** Send one alert over in-app, SMS and email. Each delivery attempt is logged with its real outcome. */
async function dispatchAlert(alert, bin) {
  const settings = await getSettings();
  // In-app: everyone who may view alerts. SMS/email: admins and users who may manage alerts.
  const people = await User.find({ is_active: true, approval_status: 'approved', $or: [{ role: 'admin' }, { permissions: 'alerts.view' }] }).lean();
  const admins = people.map((u) => ({ id: u._id, email: u.email, phone: u.phone, push: u.role === 'admin' || (u.permissions || []).includes('alerts.manage') }));
  const alertId = alert._id || alert.id;
  const text = formatAlert({ ...alert, id: String(alertId) }, bin);
  for (const u of admins) {
    await log(alertId, u.id, 'in_app', 'sent', text);
    sockets.emit(`user:${u.id}`, 'notification:new', { alert_id: String(alertId) });
    if (u.push && settings.notify_sms === 'true') {
      const tw = getTwilio();
      if (!u.phone) await log(alertId, u.id, 'sms', 'skipped', 'user has no phone number');
      else if (!tw) await log(alertId, u.id, 'sms', 'skipped', 'Twilio not configured');
      else {
        try { await tw.messages.create({ to: u.phone, from: cfg.twilio.from, body: text }); await log(alertId, u.id, 'sms', 'sent', u.phone); }
        catch (e) { logger.warn('SMS failed', e.message); await log(alertId, u.id, 'sms', 'failed', e.message.slice(0, 200)); }
      }
    }
    if (u.push && settings.notify_email === 'true') {
      const m = getMailer();
      if (!m) await log(alertId, u.id, 'email', 'skipped', 'SMTP not configured');
      else {
        try { await m.sendMail({ from: cfg.smtp.from, to: u.email, subject: `Smart Waste alert: ${alert.type}`, text }); await log(alertId, u.id, 'email', 'sent', u.email); }
        catch (e) { logger.warn('Email failed', e.message); await log(alertId, u.id, 'email', 'failed', e.message.slice(0, 200)); }
      }
    }
  }
  await Alert.updateOne({ _id: alertId }, { last_notified_at: new Date() });
}

async function sendMail(to, subject, text) {
  const m = getMailer();
  if (!m) return { sent: false, reason: 'SMTP not configured' };
  await m.sendMail({ from: cfg.smtp.from, to, subject, text });
  return { sent: true };
}
module.exports = { dispatchAlert, sendMail, formatAlert };
