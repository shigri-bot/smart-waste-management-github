const { Server } = require('socket.io');
const jwt = require('jsonwebtoken');
const cfg = require('../config/env');
let io = null;

function init(httpServer) {
  io = new Server(httpServer, { cors: { origin: cfg.clientOrigin, credentials: true } });
  io.use((socket, next) => {
    try {
      const p = jwt.verify(socket.handshake.auth?.token, cfg.jwtSecret);
      socket.data.role = p.role; socket.data.userId = p.sub; next();
    } catch { next(new Error('unauthorized')); }
  });
  io.on('connection', (socket) => {
    socket.join(socket.data.role === 'employee' ? 'employees' : 'admins'); // 'admins' room = all staff roles
    socket.join(`user:${socket.data.userId}`);
  });
  return io;
}
/** Safe to call before init (e.g. in tests/seed scripts). */
const emit = (room, event, payload) => { if (io) io.to(room).emit(event, payload); };
const broadcast = (event, payload) => { if (io) io.emit(event, payload); };
module.exports = { init, emit, broadcast };
