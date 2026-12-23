const { Server } = require('socket.io');
const jwt = require('jsonwebtoken');
const cfg = require('../config/env');
const perms = require('../utils/permissions');
let io = null;

/** Which permissions may receive each event. Administrators ('*') receive everything. Drivers only get what is marked. */
const AUDIENCE = {
  'bin:update': { perms: ['bins.view', 'dashboard.view'], drivers: true },
  'alert:new': { perms: ['alerts.view', 'dashboard.view'] },
  'alert:resolved': { perms: ['alerts.view'] },
  'collection:update': { perms: ['collections.view', 'routes.view', 'dashboard.view'] },
  'route:updated': { perms: ['routes.view', 'vehicles.view'] },
  'vehicle:update': { perms: ['vehicles.view'] },
  'vehicle:status': { perms: ['vehicles.view'] },
  'device:online': { perms: ['bins.view', 'vehicles.view'] },
  'device:offline': { perms: ['bins.view', 'vehicles.view'] },
};
/** Extra names for the same event, so integrations can use either. */
const ALIASES = { 'bin:update': 'bin:updated', 'alert:new': 'alert:created', 'vehicle:update': 'vehicle:location' };

async function joinRooms(socket) {
  const { User, Employee } = require('../models');
  const u = await User.findById(socket.data.userId).lean();
  for (const room of [...socket.rooms]) if (room !== socket.id) socket.leave(room);
  if (!u || !u.is_active || u.approval_status !== 'approved') return socket.disconnect(true);
  socket.join(`user:${u._id}`);
  if (u.role === 'employee') {
    socket.join('employees');
    const e = await Employee.findOne({ user_id: u._id }).select('_id').lean();
    if (e) socket.join(`employee:${e._id}`);
  } else for (const p of perms.effective(u)) socket.join(`perm:${p}`);
  return null;
}

function init(httpServer) {
  io = new Server(httpServer, { cors: { origin: cfg.clientOrigin, credentials: true } });
  io.use(async (socket, next) => {
    try {
      const p = jwt.verify(socket.handshake.auth?.token, cfg.jwtSecret);
      socket.data.userId = p.sub;
      await joinRooms(socket);
      next();
    } catch { next(new Error('unauthorized')); }
  });
  io.on('connection', () => {});
  return io;
}
/** Re-evaluate a user's rooms after their role, permissions or active state changed. */
async function refreshUser(userId) {
  if (!io) return;
  for (const s of await io.in(`user:${userId}`).fetchSockets()) await joinRooms(io.sockets.sockets.get(s.id));
}
function send(event, payload, room) {
  if (!io) return;
  const a = AUDIENCE[event];
  let target = io;
  if (a) target = io.to(['perm:*', ...a.perms.map((p) => `perm:${p}`), ...(a.drivers ? ['employees'] : [])]);
  else if (room) target = io.to(room);
  target.emit(event, payload);
  if (ALIASES[event]) target.emit(ALIASES[event], payload);
}
/** Safe to call before init (e.g. in tests/seed scripts). Role-based events ignore `room` and follow AUDIENCE. */
const emit = (room, event, payload) => send(event, payload, room);
const broadcast = (event, payload) => send(event, payload);
/** Always deliver to one room (e.g. a single driver), bypassing AUDIENCE. */
const emitTo = (room, event, payload) => { if (io) io.to(room).emit(event, payload); };
module.exports = { init, emit, broadcast, emitTo, refreshUser, close: () => io?.close() };
