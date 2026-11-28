#!/usr/bin/env node
/**
 * auth-status.js — 查"我现在到底在线没、绑的是哪个号"（零依赖，只读）
 *
 *   node tools/auth-status.js
 *   node tools/auth-status.js --local 172.18.233.22
 *   node tools/auth-status.js --portal "http://x/webauth.do?..." --json
 *   node tools/auth-status.js --last            # 顺便读 oneclick/visitor-accounts.txt 里最后一条账号
 */
'use strict';

const http = require('node:http');
const https = require('node:https');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const { URL } = require('node:url');

const argv = process.argv.slice(2);
function arg(name, def) {
  const i = argv.indexOf('--' + name);
  if (i < 0) return def;
  const v = argv[i + 1];
  return v && !v.startsWith('--') ? v : true;
}
const OPT = {
  portal: arg('portal', null),
  local: arg('local', null),
  json: argv.includes('--json'),
  last: argv.includes('--last'),
  timeout: Number(arg('timeout', 10)) * 1000,
  ua: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
};

function request(url) {
  return new Promise((resolve) => {
    let u;
    try { u = new URL(url); } catch { return resolve({ error: 'bad-url' }); }
    const isHttps = u.protocol === 'https:';
    const mod = isHttps ? https : http;
    const req = mod.request({
      protocol: u.protocol,
      hostname: u.hostname,
      port: u.port || (isHttps ? 443 : 80),
      path: u.pathname + u.search,
      method: 'GET',
      localAddress: OPT.local || undefined,
      timeout: OPT.timeout,
      rejectUnauthorized: false,
      headers: { 'User-Agent': OPT.ua, 'Accept': '*/*', 'Connection': 'close' },
    }, (res) => {
      const c = [];
      res.on('data', (d) => c.push(d));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(c).toString('utf8') }));
    });
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', (e) => resolve({ error: e.code || e.message }));
    req.end();
  });
}

function postForm(url, bodyStr) {
  return new Promise((resolve) => {
    const u = new URL(url);
    const isHttps = u.protocol === 'https:';
    const mod = isHttps ? https : http;
    const b = Buffer.from(bodyStr || '');
    const req = mod.request({
      hostname: u.hostname, port: u.port || (isHttps ? 443 : 80), path: u.pathname,
      method: 'POST', localAddress: OPT.local || undefined, timeout: OPT.timeout, rejectUnauthorized: false,
      headers: { 'User-Agent': OPT.ua, 'Content-Type': 'application/x-www-form-urlencoded', 'Content-Length': b.length, 'Connection': 'close' },
    }, (res) => {
      const c = [];
      res.on('data', (d) => c.push(d));
      res.on('end', () => resolve({ status: res.statusCode, body: Buffer.concat(c).toString('utf8') }));
    });
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', (e) => resolve({ error: e.code || e.message }));
    req.write(b);
    req.end();
  });
}

async function discover() {
  for (const p of ['http://connect.rom.miui.com/generate_204', 'http://www.gstatic.com/generate_204']) {
    const r = await request(p);
    if (r.error) continue;
    if (r.status === 204) return { online: true, probe: p };
    if (r.headers.location) return { online: false, probe: p, portal: r.headers.location };
    const m = /(https?:\/\/[^"'\s]*webauth\.do\?[^"'\s]*)/.exec(r.body || '');
    if (m) return { online: false, probe: p, portal: m[1] };
  }
  return { online: null };
}

function lastAccount() {
  const f = path.join(__dirname, '..', 'oneclick', 'visitor-accounts.txt');
  try {
    const lines = fs.readFileSync(f, 'utf8').trim().split(/\r?\n/).filter(Boolean);
    if (!lines.length) return null;
    const parts = lines[lines.length - 1].split(/\s+/);
    return { time: parts[0], mobile: parts[2], password: parts[3], result: parts[5] };
  } catch { return null; }
}

function cachedPortal() {
  try {
    const f = path.join(__dirname, '..', 'oneclick', 'portal-cache.txt');
    const s = fs.readFileSync(f, 'utf8').trim();
    return s && /^https?:\/\//.test(s) ? s : null;
  } catch { return null; }
}

function guessLocal() {
  const c = [];
  for (const [name, list] of Object.entries(os.networkInterfaces())) {
    for (const a of list || []) {
      if (a.family === 'IPv4' && !a.internal) c.push({ name, address: a.address, mac: a.mac, score: /wlan|wi-?fi|无线/i.test(name) ? 10 : 0 });
    }
  }
  c.sort((a, b) => b.score - a.score);
  return c[0] || null;
}

async function main() {
  const result = { at: new Date().toISOString(), local: null, online: null, portal: null, auth: null, account: null };

  if (!OPT.local) {
    const g = guessLocal();
    if (g) { OPT.local = g.address; result.local = { ip: g.address, mac: g.mac, iface: g.name }; }
  } else {
    result.local = { ip: OPT.local };
  }

  const d = await discover();
  result.online = d.online === true;
  result.portal = OPT.portal || d.portal || cachedPortal() || null;
  result.portalSource = OPT.portal ? 'arg' : d.portal ? 'discover' : result.portal ? 'cache' : 'none';

  if (result.portal) {
    const u = new URL(result.portal);
    const query = u.search.replace(/^\?/, '');
    let r = await request(u.origin + '/getAuthResult.do?' + query);
    if (r.status === 405 || r.status === 400) {
      r = await postForm(u.origin + '/getAuthResult.do', query);
    }
    if (!r.error) {
      const okStatus = r.status >= 200 && r.status < 300;
      result.auth = {
        status: r.status,
        note: okStatus ? null : '该接口需要额外会话参数（未公开），状态以 generate_204 判定为准',
        body: (r.body || '').replace(/<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/\{[^}]*\}/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 200),
      };
    }
  }

  if (OPT.last) result.account = lastAccount();

  if (OPT.json) {
    console.log(JSON.stringify(result, null, 2));
    return result.online === true ? 0 : 1;
  }

  console.log('');
  console.log('  认证状态');
  console.log('  --------');
  console.log('  本机地址 : ' + (result.local ? result.local.ip + (result.local.mac ? '  ' + result.local.mac : '') : '(未知)'));
  console.log('  在线状态 : ' + (d.online === null ? '无法判断' : d.online ? '\x1b[32m已放行（204）\x1b[0m' : '\x1b[31m被拦截（302）\x1b[0m'));
  if (result.portal) console.log('  认证页   : ' + result.portal + '  (' + (result.portalSource || '') + ')');
  if (result.auth) {
    console.log('  getAuthResult.do : HTTP ' + result.auth.status + (result.auth.note ? '  ' + result.auth.note : ''));
    if (result.auth.body) console.log('    ' + result.auth.body.slice(0, 200));
  }
  if (OPT.last) {
    if (result.account) console.log('  上次账号 : ' + result.account.mobile + ' / ' + result.account.password + '  (' + result.account.time + ' ' + result.account.result + ')');
    else console.log('  上次账号 : 没有记录');
  }
  console.log('');
  return result.online === true ? 0 : 1;
}

main().then((c) => process.exit(c)).catch((e) => { console.error(e && e.stack || e); process.exit(2); });
