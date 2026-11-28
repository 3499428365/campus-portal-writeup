#!/usr/bin/env node
// auth-check.js — 用给定凭据走 portal 主认证并验证出口
// 目标与参数全部来自环境变量，源码不含任何硬编码地址
const http = require('http');

const HOST = process.env.PORTAL_HOST || '127.0.0.1';
const PORT = Number(process.env.PORTAL_PORT || 8888);
const PARAMS = process.env.PORTAL_PARAMS || '';
const USER = process.env.PORTAL_USER || '';
const PASS = process.env.PORTAL_PASS || '';

const jar = {};
function req(method, path, body) {
  return new Promise((resolve, reject) => {
    const cookie = Object.entries(jar).map(([k, v]) => k + '=' + v).join('; ');
    const headers = Object.assign({ 'User-Agent': 'Mozilla/5.0' }, cookie ? { Cookie: cookie } : {});
    if (body) {
      headers['Content-Type'] = 'application/x-www-form-urlencoded';
      headers['Content-Length'] = Buffer.byteLength(body);
    }
    const r = http.request({ host: HOST, port: PORT, path, method, headers }, (res) => {
      for (const sc of res.headers['set-cookie'] || []) {
        const kv = sc.split(';')[0];
        const i = kv.indexOf('=');
        jar[kv.slice(0, i)] = kv.slice(i + 1);
      }
      const buf = [];
      res.on('data', (d) => buf.push(d));
      res.on('end', () => resolve({ status: res.statusCode, body: Buffer.concat(buf).toString('utf8') }));
    });
    r.on('error', reject);
    r.setTimeout(15000, () => r.destroy(new Error('timeout')));
    if (body) r.write(body);
    r.end();
  });
}

const form = (o) => Object.entries(o).map(([k, v]) => encodeURIComponent(k) + '=' + encodeURIComponent(v)).join('&');

(async () => {
  const base = '/webauth.do?' + PARAMS;
  await req('GET', base);
  const r = await req('POST', base, form({ userId: USER, passwd: PASS, act: 'LOGIN', urlParameter: PARAMS }));
  const ok = /认证成功/.test(r.body);
  console.log(ok ? 'AUTH OK' : 'AUTH FAILED', r.status);
  if (!ok) process.exit(1);
  const probe = (host, path) => new Promise((resolve) => {
    const q = http.request({ host, port: 80, path, method: 'GET', headers: { 'User-Agent': 'x' } }, (res) => {
      let n = 0;
      res.on('data', (d) => (n += d.length));
      res.on('end', () => resolve(host + ' -> ' + res.statusCode));
    });
    q.on('error', (e) => resolve(host + ' -> ERR ' + e.code));
    q.setTimeout(10000, () => q.destroy(new Error('t')));
    q.end();
  });
  console.log(await probe('connect.rom.miui.com', '/generate_204'));
})();