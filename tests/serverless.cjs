/**
 * 測試用：用 NODE_OPTIONS=--require 掛進網站，網站的程式不用改。
 *
 * - 寄信一律轉到測試自己開的假信箱（mailbox.mjs），其他連外一律擋下。
 * - 模仿 Vercel：請求帶 x-test-freeze 時，回應送完、交代過要等的事（waitUntil）也做完，
 *   程式就停住不動。沒有交代的事會停在半路，跟線上一樣。
 */
const dns = require('node:dns');
const http = require('node:http');
const net = require('node:net');
const tls = require('node:tls');

const MAILBOX = Number(process.env.TEST_MAILBOX_PORT);
const LOCAL = /^(localhost|127\.0\.0\.1|::1)$/;

for (const owner of [dns, dns.Resolver.prototype]) {
  for (const name of ['resolve4', 'resolve6']) {
    const real = owner[name];
    owner[name] = function (host, ...args) {
      if (!/(^|\.)gmail\.com$/.test(host)) return real.call(this, host, ...args);
      process.nextTick(args.at(-1), null, name === 'resolve4' ? ['192.0.2.25'] : []);
    };
  }
}

const connect = net.Socket.prototype.connect;
net.Socket.prototype.connect = function (...args) {
  const first = Array.isArray(args[0]) ? args[0][0] : args[0];
  const options = typeof first === 'object' && first ? first : { port: first, host: args[1] };
  if (options.path || LOCAL.test(options.host || 'localhost')) return connect.apply(this, args);
  process.nextTick(() => this.destroy(new Error('測試時不連外')));
  return this;
};
const tlsConnect = tls.connect;
tls.connect = function (...args) {
  const options = args.find((a) => a && typeof a === 'object') ?? {};
  if (Number(options.port) !== 465 || !MAILBOX) return tlsConnect.apply(this, args);
  const socket = new net.Socket();
  connect.call(socket, { host: '127.0.0.1', port: MAILBOX }, args.find((a) => typeof a === 'function'));
  return socket;
};

let pending = 0;
let wantsFreeze = false;
const freezeWhenIdle = () => {
  if (!wantsFreeze || pending) return;
  wantsFreeze = false;
  process.kill(process.pid, 'SIGSTOP');
};
const later = () => setImmediate(freezeWhenIdle);
globalThis[Symbol.for('@next/request-context')] = {
  get: () => ({
    waitUntil(promise) {
      pending += 1;
      Promise.resolve(promise).catch(() => {}).finally(() => { pending -= 1; later(); });
    },
  }),
};

const emit = http.Server.prototype.emit;
http.Server.prototype.emit = function (event, req, res) {
  if (event === 'request' && req.headers['x-test-freeze']) {
    res.once('close', () => { wantsFreeze = true; later(); });
  }
  return emit.apply(this, arguments);
};
