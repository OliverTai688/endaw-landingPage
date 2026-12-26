/** 假信箱：網站寄出來的信都到這裡，不會真的寄出去。 */
import net from 'node:net';

const decode = (raw) =>
  raw
    .replace(/=\?UTF-8\?B\?(.*?)\?=\s*/gi, (_, b) => Buffer.from(b, 'base64').toString())
    .replace(/=\r\n/g, '')
    .replace(/((?:=[0-9A-F]{2})+)/g, (hex) => Buffer.from(hex.replaceAll('=', ''), 'hex').toString());

export async function openMailbox() {
  const box = {
    /** 收到的信：{ to, raw } */
    mails: [],
    /** 每封信收下之前要等多久 */
    delay: 0,
    /** 這些收件人一律退信 */
    reject: new Set(),
    port: 0,
    to: () => box.mails.map((m) => m.to).sort(),
    clear() { box.mails.length = 0; box.delay = 0; box.reject.clear(); },
    close: () => new Promise((resolve) => { for (const s of sockets) s.destroy(); server.close(resolve); }),
  };
  const sockets = new Set();
  const server = net.createServer((socket) => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket)).on('error', () => {});
    const say = (line) => socket.write(`${line}\r\n`);
    let buffer = '', body = null, to = '';
    say('220 mailbox');
    socket.on('data', (chunk) => {
      buffer += chunk.toString();
      for (let end; (end = buffer.indexOf('\r\n')) >= 0; ) {
        const line = buffer.slice(0, end);
        buffer = buffer.slice(end + 2);
        if (body !== null) {
          if (line !== '.') { body += `${line}\r\n`; continue; }
          const mail = { to, raw: decode(body) };
          body = null;
          setTimeout(() => { box.mails.push(mail); say('250 ok'); }, box.delay);
        } else if (/^EHLO/i.test(line)) socket.write('250-mailbox\r\n250 AUTH PLAIN\r\n');
        else if (/^AUTH/i.test(line)) say('235 ok');
        else if (/^RCPT TO/i.test(line)) {
          to = /<(.*)>/.exec(line)[1];
          say(box.reject.has(to) ? '550 no such user' : '250 ok');
        } else if (/^DATA/i.test(line)) { body = ''; say('354 go'); }
        else if (/^QUIT/i.test(line)) { say('221 bye'); socket.end(); }
        else say('250 ok');
      }
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  box.port = server.address().port;
  return box;
}
