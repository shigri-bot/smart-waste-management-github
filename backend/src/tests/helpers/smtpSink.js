/** Tiny local SMTP server so tests exercise the real Nodemailer path without sending real mail. */
const net = require('net');
function start() {
  const mails = [];
  const server = net.createServer((s) => {
    let data = false, buf = '', body = '';
    s.write('220 test\r\n');
    s.on('data', (c) => {
      buf += c;
      let i;
      while ((i = buf.indexOf('\r\n')) > -1) {
        const line = buf.slice(0, i); buf = buf.slice(i + 2);
        if (data) { if (line === '.') { data = false; mails.push(body); body = ''; s.write('250 ok\r\n'); } else body += `${line}\n`; continue; }
        if (/^DATA/i.test(line)) { data = true; s.write('354 go\r\n'); }
        else if (/^QUIT/i.test(line)) s.end('221 bye\r\n');
        else s.write('250 ok\r\n');
      }
    });
    s.on('error', () => {});
  });
  return new Promise((res) => server.listen(0, '127.0.0.1', () => res({ port: server.address().port, mails, close: () => server.close() })));
}
module.exports = { start };
