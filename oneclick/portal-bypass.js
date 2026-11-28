#!/usr/bin/env node
/**
 * portal-bypass.js — 校园网 portal 一键认证（Node 跨平台版，零依赖）
 *
 *   node oneclick/portal-bypass.js                       # 自动探测 + 自动登记 + 认证
 *   node oneclick/portal-bypass.js --dry-run             # 只探测和解析，不提交
 *   node oneclick/portal-bypass.js --mobile <号> --password <密码>   # 复用已有账号
 *   node oneclick/portal-bypass.js --force               # 已在线也重新认证（刷新 MAC 绑定）
 *   node oneclick/portal-bypass.js --log run.log --save accounts.txt
 *
 * 只用标准库，Node 16+。退出码 0 = 已连通。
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
  mobile: arg('mobile', null),
  password: arg('password', null),
  force: argv.includes('--force'),
  dryRun: argv.includes('--dry-run'),
  noSave: argv.includes('--no-save'),
  save: arg('save', null),
  log: arg('log', null),
  timeout: Number(arg('timeout', 15)) * 1000,
  ua: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
};

const jar = new Map();
let logFd = null;

function note(msg) {
  if (OPT.log) {
    try {
      if (logFd === null) logFd = fs.openSync(OPT.log, 'a');
      fs.writeSync(logFd, new Date().toISOString() + '  ' + msg + '\n');
    } catch (_) { /* ignore */ }
  }
}
function say(m) { console.log(m); note(m); }
function ok(m) { console.log('\x1b[32m[+] ' + m + '\x1b[0m'); note('[ok] ' + m); }
function warn(m) { console.log('\x1b[33m[!] ' + m + '\x1b[0m'); note('[warn] ' + m); }
function bad(m) { console.log('\x1b[31m[-] ' + m + '\x1b[0m'); note('[fail] ' + m); }

function cookieHeader() {
  if (!jar.size) return undefined;
  return Array.from(jar.entries()).map(([k, v]) => k + '=' + v).join('; ');
}
function storeCookies(res) {
  const sc = res.headers['set-cookie'];
  if (!sc) return;
  for (const line of sc) {
    const kv = line.split(';')[0];
    const i = kv.indexOf('=');
    if (i > 0) jar.set(kv.slice(0, i).trim(), kv.slice(i + 1).trim());
  }
}

function request(url, opts = {}) {
  return new Promise((resolve) => {
    let u;
    try { u = new URL(url); } catch { return resolve({ error: 'bad-url' }); }
    const isHttps = u.protocol === 'https:';
    const mod = isHttps ? https : http;
    const body = opts.body ? Buffer.from(opts.body) : null;
    const headers = Object.assign({
      'User-Agent': OPT.ua,
      'Accept': 'text/html,application/json,*/*',
      'Accept-Language': 'zh-CN,zh;q=0.9',
      'Connection': 'close',
    }, cookieHeader() ? { Cookie: cookieHeader() } : {}, opts.headers || {});
    if (body) {
      headers['Content-Type'] = opts.ctype || 'application/x-www-form-urlencoded';
      headers['Content-Length'] = body.length;
    }
    const req = mod.request({
      protocol: u.protocol,
      hostname: u.hostname,
      port: u.port || (isHttps ? 443 : 80),
      path: u.pathname + u.search,
      method: opts.method || 'GET',
      localAddress: OPT.local || undefined,
      timeout: OPT.timeout,
      rejectUnauthorized: false,
      headers,
    }, (res) => {
      storeCookies(res);
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({
        status: res.statusCode,
        headers: res.headers,
        body: Buffer.concat(chunks).toString('utf8'),
      }));
    });
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', (e) => resolve({ error: e.code || e.message }));
    if (body) req.write(body);
    req.end();
  });
}

function parseHidden(html) {
  const out = {};
  const re = /<input\b[^>]*>/gi;
  let m;
  while ((m = re.exec(html))) {
    const tag = m[0];
    const n = /name\s*=\s*["']([^"']*)["']/i.exec(tag);
    if (!n) continue;
    const v = /value\s*=\s*["']([^"']*)["']/i.exec(tag);
    out[n[1]] = v ? v[1] : '';
  }
  return out;
}

function guessLocal() {
  const cands = [];
  for (const [name, list] of Object.entries(os.networkInterfaces())) {
    for (const a of list || []) {
      if (a.family !== 'IPv4' || a.internal) continue;
      let score = 0;
      if (/^172\.|^10\.|^192\.168\./.test(a.address)) score += 2;
      if (/wlan|wi-?fi|wireless|无线/i.test(name)) score += 10;
      if (name && /ethernet|以太网/i.test(name)) score -= 3;
      cands.push({ name, address: a.address, mac: a.mac, score });
    }
  }
  cands.sort((a, b) => b.score - a.score);
  return cands[0] || null;
}

const SURNAME = ['张', '王', '李', '赵', '刘', '陈', '杨', '黄', '周', '吴'];
const GIVEN = ['伟', '强', '磊', '娜', '洋', '敏', '雪', '琳', '涛', '琳'];
const ID_PREFIX = ['110101', '310101', '440101', '441203', '320102', '510104', '420102', '370202', '500103', '610102'];

function randInt(n) { return Math.floor(Math.random() * n); }
function pick(a) { return a[randInt(a.length)]; }

function makeIdCard() {
  const prefix = pick(ID_PREFIX);
  const y = 1990 + randInt(12);
  const m = 1 + randInt(12);
  const d = 1 + randInt(28);
  const seq = 100 + randInt(900);
  const body = prefix + String(y) + String(m).padStart(2, '0') + String(d).padStart(2, '0') + String(seq);
  const w = [7, 9, 10, 5, 8, 4, 2, 1, 6, 3, 7, 9, 10, 5, 8, 4, 2];
  const c = ['1', '0', 'X', '9', '8', '7', '6', '5', '4', '3', '2'];
  let sum = 0;
  for (let i = 0; i < 17; i++) sum += Number(body[i]) * w[i];
  return body + c[sum % 11];
}
function makeMobile() { return '1' + (3 + randInt(7)) + String(100000000 + randInt(899999999)); }
function makePassword() { return 'Aa' + String(10000000 + randInt(89999999)); }
function makeName() { return pick(SURNAME) + pick(GIVEN); }

function form(obj) {
  return Object.keys(obj).map((k) => encodeURIComponent(k) + '=' + encodeURIComponent(String(obj[k]))).join('&');
}

async function discover() {
  const probes = [
    'http://connect.rom.miui.com/generate_204',
    'http://www.gstatic.com/generate_204',
    'http://captive.apple.com/hotspot-detect.html',
  ];
  for (const p of probes) {
    const r = await request(p);
    if (r.error) continue;
    if (r.status === 204) return { online: true, probe: p };
    if (r.headers.location) return { online: false, probe: p, portal: r.headers.location, status: r.status };
    if (r.status === 200 && r.body && r.body.length < 400 && !/webauth/.test(r.body)) return { online: true, probe: p };
    const m = /(https?:\/\/[^"'\s]*webauth\.do\?[^"'\s]*)/.exec(r.body || '');
    if (m) return { online: false, probe: p, portal: m[1], status: r.status };
  }
  return { online: null };
}

async function main() {
  console.log('');
  console.log('  Portal 一键认证 (Node 版)');
  console.log('  -------------------------');

  if (!OPT.local) {
    const g = guessLocal();
    if (g) {
      OPT.local = g.address;
      ok('网卡: ' + g.name + '  ' + g.address + '  ' + (g.mac || ''));
    } else {
      warn('没有找到可用的 IPv4 网卡，将使用系统默认路由');
    }
  } else {
    say('[*] 使用指定地址 ' + OPT.local);
  }

  let portal = OPT.portal;
  if (!portal) {
    say('[*] 探测是否已联网');
    const d = await discover();
    if (d.online === true && !OPT.force) {
      ok('当前已经可以上网，无需认证（要强制重认证加 --force）');
      return 0;
    }
    if (d.online === null) warn('三个探测地址都没有明确结果，尝试继续');
    portal = d.portal;
    if (!portal) { bad('没有抓到认证跳转地址，用 --portal 手动指定'); return 1; }
  }
  ok('认证地址: ' + portal);
  if (!argv.includes('--no-cache')) {
    try { fs.writeFileSync(path.join(__dirname, 'portal-cache.txt'), portal + '\n'); } catch (_) { /* ignore */ }
  }

  const u = new URL(portal);
  const origin = u.origin;
  const query = u.search.replace(/^\?/, '');

  say('[*] 抓取认证页');
  const page = await request(portal);
  if (page.error || page.status !== 200) { bad('认证页抓取失败 ' + (page.error || page.status)); return 1; }
  const hidden = parseHidden(page.body);
  const count = Object.keys(hidden).length;
  if (count < 3) { bad('只解析到 ' + count + ' 个表单字段，这家 portal 不是这一套'); return 1; }
  ok('隐藏字段 ' + count + ' 个');

  let mobile = OPT.mobile || null;
  let password = OPT.password || null;
  const loginOnly = Boolean(OPT.mobile && OPT.password);

  if (loginOnly) {
    say('[*] 复用已有账号 ' + mobile);
  } else {
    if (OPT.dryRun) {
      warn('DryRun: 解析完成，未提交任何请求');
      console.log('  portal  : ' + origin);
      console.log('  query   : ' + query);
      console.log('  拟用账号: ' + (mobile || '(随机生成)'));
      Object.keys(hidden).sort().forEach((k) => console.log('  ' + k + ' = ' + hidden[k]));
      return 0;
    }
    const name = makeName();
    const idcard = makeIdCard();
    let passwd = password || makePassword();
    mobile = mobile || makeMobile();
    const address = pick(['某省某市某区某路1号', '某省某市某街道8号', '某省某市某小区3栋']);

    let created = false;
    for (let attempt = 1; attempt <= 3; attempt++) {
      say('[*] 提交访客登记（第 ' + attempt + ' 次）');
      const body = form({
        authorizedQrcodeId: hidden.authorizedQrcodeId || '-1',
        authorizedAccountId: hidden.authorizedAccountId || 'radius_share',
        accountName: name,
        idCardNum: idcard,
        linkAddress: address,
        accountMobile: mobile,
        accountPwd: passwd,
      });
      const reg = await request(origin + '/api/visitor-input.do', { method: 'POST', body });
      note('register -> ' + (reg.status || reg.error) + ' ' + String(reg.body || '').slice(0, 200));
      if (!reg.error && /"errcode"\s*:\s*"0"/.test(reg.body || '')) {
        const mm = /"accountMobile"\s*:\s*\\"([^\\"]+)\\"/.exec(reg.body || '');
        const pp = /"accountPwd"\s*:\s*\\"([^\\"]+)\\"/.exec(reg.body || '');
        if (mm) mobile = mm[1];
        if (pp) passwd = pp[1];
        created = true;
        break;
      }
      if (/已存在|重复|已被使用|已注册/.test(reg.body || '')) { mobile = makeMobile(); continue; }
      warn('登记失败: ' + String(reg.body || reg.error || '').slice(0, 200));
      await new Promise((r) => setTimeout(r, 2000));
    }
    if (!created) { bad('访客登记三次都没成功（可能审核真的开了，见 docs/03-breakthrough.md）'); return 1; }
    password = passwd;
    ok('账号 ' + mobile + ' / 密码 ' + password);
  }

  say('[*] 提交认证');
  const auth = Object.assign({}, hidden);
  auth.userId = mobile;
  auth.passwd = password;
  auth.act = 'LOGIN';
  auth.urlParameter = query;
  if (!auth.hostIp) auth.hostIp = origin + '/';
  const res = await request(origin + '/webauth.do?' + query, { method: 'POST', body: form(auth) });
  note('auth -> ' + (res.status || res.error));
  const success = !res.error && /认证成功|已在线|loginSuccess|success/i.test(res.body || '');
  if (success) ok('认证成功'); else {
    warn('认证返回异常，片段: ' + String(res.body || '').slice(0, 300));
  }

  say('[*] 验证出口');
  let online = false;
  for (const p of ['http://connect.rom.miui.com/generate_204', 'http://www.gstatic.com/generate_204']) {
    const v = await request(p);
    if (!v.error && v.status === 204) { online = true; break; }
  }
  if (online) ok('出口已连通 (204)'); else warn('仍未连通：可能有延迟，稍后重试或看 --log');

  console.log('');
  console.log('\x1b[36m账号: ' + mobile + '\x1b[0m');
  console.log('\x1b[36m密码: ' + password + '\x1b[0m');
  if (!loginOnly) console.log('（下次掉线：--mobile ' + mobile + ' --password ' + password + '）');

  if (!loginOnly && !OPT.noSave) {
    const target = OPT.save || path.join(__dirname, 'visitor-accounts.txt');
    try {
      fs.appendFileSync(target, new Date().toISOString() + '  ' + mobile + '  ' + password + '  ' + (OPT.local || '-') + '  ' + (online ? 'OK' : 'FAIL') + '\n');
      console.log('已追加到: ' + target);
    } catch (e) { warn('写文件失败: ' + e.message); }
  }
  return success && online ? 0 : 1;
}

main().then((code) => process.exit(code)).catch((e) => { bad(e && e.stack || String(e)); process.exit(1); });
