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
    host: cfg.smtp.host, port: cfg.smtp.port, secure: cfg.smtp.port === 465, connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 20000,
    auth: cfg.smtp.user ? { user: cfg.smtp.user, pass: cfg.smtp.pass } : undefined,
  });
  return mailer;
}
const log = (alertId, userId, channel, status, detail) => Notification.create({ alert_id: alertId, user_id: userId, channel, status, detail });

const ACTION = {
  warning: 'Plan a collection for this bin soon.', full: 'Assign a collection today.', critical: 'Collect immediately: the bin is about to overflow.',
  sensor_offline: 'Check power, Wi-Fi and wiring of the bin sensor.', gps_offline: 'Call the driver and check tracker power, antenna and network.',
  maintenance_due: 'Book the vehicle for service and record it in maintenance history.', vehicle_unavailable: 'Reassign its routes to another vehicle.',
  route_problem: 'Contact the driver and check the route.', collection_overdue: 'Follow up with the assigned driver.', bin_issue: 'Send staff to inspect the bin.', system: 'Check the server logs.',
};
const mapLink = (lat, lng) => (lat == null ? null : `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lng}#map=17/${lat}/${lng}`);

/** Short line for SMS and in-app. */
function formatAlert(a, bin, vehicle) {
  return `[${String(a.priority).toUpperCase()}] ${a.message}` +
    (bin ? ` | Bin ${bin.bin_code}, ${bin.location_text || bin.name}` : '') +
    (vehicle ? ` | Vehicle ${vehicle.reg_number}` : '') +
    (a.waste_level != null ? ` | Level ${a.waste_level}%` : '') + ` | Alert #${a.id}`;
}
/** Full e-mail body. */
function formatEmail(a, bin, vehicle) {
  const where = bin ? `${bin.location_text || bin.name} (${bin.latitude}, ${bin.longitude})`
    : vehicle?.last_lat != null ? `${vehicle.last_lat}, ${vehicle.last_lng} (last known)` : 'No position on record';
  const link = bin ? mapLink(bin.latitude, bin.longitude) : mapLink(vehicle?.last_lat, vehicle?.last_lng);
  return [a.message, '',
    bin && `Bin ID: ${bin.bin_code}`, vehicle && `Vehicle ID: ${vehicle.reg_number}`,
    `Alert type: ${a.type} (${a.priority})`, `Current location: ${where}`, link && `Map: ${link}`,
    a.waste_level != null && `Garbage level: ${a.waste_level}%`,
    `Time: ${new Date(a.created_at || Date.now()).toISOString()}`,
    `Recommended action: ${ACTION[a.type] || 'Review in the dashboard.'}`, `Alert #${a.id}`,
  ].filter((x) => typeof x === 'string').join('\n');
}

/** Send one alert over in-app, SMS and email. Each delivery attempt is logged with its real outcome. */
async function dispatchAlert(alert, bin, vehicle) {
  const settings = await getSettings();
  // In-app: everyone who may view alerts. SMS/email: admins and users who may manage alerts.
  const people = await User.find({ is_active: true, approval_status: 'approved', $or: [{ role: 'admin' }, { permissions: 'alerts.view' }] }).lean();
  const admins = people.map((u) => ({ id: u._id, email: u.email, phone: u.phone, push: u.role === 'admin' || (u.permissions || []).includes('alerts.manage') }));
  const alertId = alert._id || alert.id;
  const text = formatAlert({ ...alert, id: String(alertId) }, bin, vehicle);
  const email = formatEmail({ ...alert, id: String(alertId) }, bin, vehicle);
  const subject = `Smart Waste alert: ${alert.type}${bin ? ` - ${bin.bin_code}` : vehicle ? ` - ${vehicle.reg_number}` : ''}`;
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
        try { await m.sendMail({ from: cfg.smtp.from, to: u.email, subject, text: email }); await log(alertId, u.id, 'email', 'sent', u.email); }
        catch (e) { logger.warn('Email failed', e.message); await log(alertId, u.id, 'email', 'failed', e.message.slice(0, 200)); }
      }
    }
  }
  // Extra mailboxes (e.g. an operations inbox) from ALERT_EMAIL_TO.
  if (settings.notify_email === 'true') for (const to of String(process.env.ALERT_EMAIL_TO || '').split(',').map((x) => x.trim()).filter(Boolean)) {
    const m = getMailer();
    if (!m) await log(alertId, undefined, 'email', 'skipped', 'SMTP not configured');
    else {
      try { await m.sendMail({ from: cfg.smtp.from, to, subject, text: email }); await log(alertId, undefined, 'email', 'sent', to); }
      catch (e) { logger.warn('Email failed', e.message); await log(alertId, undefined, 'email', 'failed', e.message.slice(0, 200)); }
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
module.exports = { dispatchAlert, sendMail, formatAlert, formatEmail };
