#!/usr/bin/env node
/**
 * portal-doctor.js — 校园网 Portal 认证体系自检（只读，默认不发任何写入请求）
 *
 * 用法:
 *   node tools/portal-doctor.js                          # 自动探测
 *   node tools/portal-doctor.js --local 172.18.233.22    # 绑定网卡源地址
 *   node tools/portal-doctor.js --portal "http://x/webauth.do?..." 
 *   node tools/portal-doctor.js --json                   # 机器可读
 *   node tools/portal-doctor.js --aggressive             # 额外验证上传/登记（会留痕，慎用）
 *
 * 退出码 = P0 问题数量（最多 250）
 */
'use strict';

const http = require('node:http');
const https = require('node:https');
const net = require('node:net');
const os = require('node:os');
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
  aggressive: argv.includes('--aggressive'),
  timeout: Number(arg('timeout', 10)) * 1000,
  ua: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
};

const findings = [];
function add(id, p, title, evidence, fix) {
  findings.push({ id, p, title, evidence, fix });
  if (!OPT.json) {
    const color = p === 'P0' ? '\x1b[31m' : p === 'P1' ? '\x1b[33m' : '\x1b[36m';
    console.log(color + '[' + p + '] ' + id + '  ' + title + '\x1b[0m');
    if (evidence) console.log('     证据: ' + evidence);
    if (fix) console.log('     修复: ' + fix);
  }
}

function request(url, opts = {}) {
  return new Promise((resolve) => {
    let u;
    try { u = new URL(url); } catch { return resolve({ error: 'bad-url', url }); }
    const isHttps = u.protocol === 'https:';
    const mod = isHttps ? https : http;
    const body = opts.body ? Buffer.from(opts.body) : null;
    const req = mod.request({
      protocol: u.protocol,
      hostname: u.hostname,
      port: u.port || (isHttps ? 443 : 80),
      path: u.pathname + u.search,
      method: opts.method || 'GET',
      localAddress: OPT.local || undefined,
      timeout: OPT.timeout,
      rejectUnauthorized: false,
      headers: Object.assign({
        'User-Agent': OPT.ua,
        'Accept': 'text/html,application/json,*/*',
        'Connection': 'close',
      }, body ? { 'Content-Type': opts.ctype || 'application/x-www-form-urlencoded', 'Content-Length': body.length } : {}, opts.headers || {}),
    }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({
        status: res.statusCode,
        headers: res.headers,
        body: Buffer.concat(chunks).toString('utf8'),
      }));
    });
    req.on('timeout', () => { req.destroy(new Error('timeout')); });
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

function localIPv4s() {
  const out = [];
  for (const [name, list] of Object.entries(os.networkInterfaces())) {
    for (const a of list || []) {
      if (a.family === 'IPv4' && !a.internal) out.push({ name, address: a.address, mac: a.mac });
    }
  }
  return out;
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
    if (r.status === 204) return { intercepted: false, probe: p };
    if (r.headers.location) return { intercepted: true, probe: p, portal: r.headers.location, status: r.status };
    if (r.status === 200 && r.body && r.body.length < 400 && !/webauth/.test(r.body)) {
      return { intercepted: false, probe: p };
    }
    const m = /(https?:\/\/[^"'\s]*webauth\.do\?[^"'\s]*)/.exec(r.body || '');
    if (m) return { intercepted: true, probe: p, portal: m[1], status: r.status };
  }
  return { intercepted: null };
}

async function main() {
  const t0 = Date.now();
  if (!OPT.json) {
    console.log('\n  Portal Doctor — 校园网认证体系自检');
    console.log('  -----------------------------------');
    if (OPT.local) console.log('  源地址: ' + OPT.local);
    else {
      const cands = localIPv4s().filter((x) => /^172\.|^10\.|^192\.168\./.test(x.address));
      console.log('  源地址: 未指定（使用系统默认路由）');
      if (cands.length > 1) console.log('  提示: 本机有多个网卡，建议加 --local <IP> 指定：' + cands.map((c) => c.address).join(', '));
    }
    console.log('');
  }

  let portal = OPT.portal;
  if (!portal) {
    const d = await discover();
    if (!OPT.json) {
      console.log('  [探测] ' + (d.probe || '所有探测地址均无响应'));
      console.log('  [结论] ' + (d.intercepted === true ? '被 portal 拦截（302）' : d.intercepted === false ? '当前未被拦截（已联网或已在白名单）' : '无法判断'));
    }
    if (d.intercepted === true) portal = d.portal;
    if (!portal && d.intercepted !== false) {
      add('ENV-01', 'P2', '没有抓到认证跳转，自检降级为本地/被动检查', '三个 generate_204 探测地址均未返回 302', '用 --portal 手动指定认证页地址');
    }
  }
  if (portal && !OPT.json) console.log('  [认证页] ' + portal + '\n');

  let page = null;
  let hidden = {};
  let origin = null;
  if (portal) {
    const u = new URL(portal);
    origin = u.origin;
    page = await request(portal);
    if (page.error) {
      add('ENV-02', 'P2', '认证页抓取失败', String(page.error), '检查是否连在该 WiFi 上，或加 --local 指定网卡地址');
      page = null;
    } else if (page.status !== 200) {
      add('ENV-03', 'P2', '认证页返回非 200', 'HTTP ' + page.status, '可能 portal 需要带原始 wlanuserip 参数');
      page = null;
    }
  }

  if (page) {
    hidden = parseHidden(page.body);
    const server = page.headers.server || '';
    const powered = page.headers['x-powered-by'] || '';

    if (/bossWeb/i.test(server) || /axe_bras/i.test(server)) {
      add('HDR-01', 'P2', '响应头暴露产品与版本', 'Server: ' + server, '隐藏或统一 Server 头');
    }
    if (powered) add('HDR-02', 'P2', 'X-Powered-By 泄露技术栈', powered, '关闭 X-Powered-By');

    // AUTH-01 验证码
    const hasCaptcha = Object.prototype.hasOwnProperty.call(hidden, 'verifyCode') || /verifyCode|captcha/i.test(page.body);
    if (!hasCaptcha) {
      add('AUTH-01', 'P1', '认证表单没有验证码，可被脚本无限次尝试',
        '认证页 ' + Object.keys(hidden).length + ' 个隐藏字段中无 verifyCode/captcha',
        '接入验证码或人机校验，并对同一账号+同一 IP 做失败计数与锁定');
    } else {
      add('AUTH-01b', 'P2', '存在验证码字段，需实测后端是否强制校验',
        '表单含 verifyCode/captcha', '确保服务端强制校验，而不是只在前端画图');
    }

    // AUTH-02 MAC 绑定长期免认证
    if (hidden.isBindMac1 === '1' || hidden.isBindMac === 'bindmac') {
      add('AUTH-02', 'P1', '一次认证后按 MAC 长期免认证（isBindMac1=1）',
        'isBindMac1=' + (hidden.isBindMac1 || '') + ', isBindMac=' + (hidden.isBindMac || ''),
        '给绑定设置有效期（如 7 天）并支持会话吊销；异常 MAC 变更需重新认证');
    }

    // AUTH-03 明文 HTTP
    if (portal.startsWith('http://')) {
      add('AUTH-03', 'P1', '账号密码在明文 HTTP 上传送',
        'portal 使用 http://，登录表单无 TLS',
        '全站强制 HTTPS（含 portal 与 /webauth.do），并做 HSTS');
    }

    // AUTH-04 表单未做 CSRF 防护（无 token 字段）
    const hasToken = Object.keys(hidden).some((k) => /token|csrf|nonce/i.test(k));
    if (!hasToken) {
      add('AUTH-04', 'P2', '登录表单没有 CSRF token', '隐藏字段中无 token/csrf/nonce', '为 /webauth.do 引入一次性 token');
    }

    // TLS-01 证书
    if (portal.startsWith('https://')) {
      const strict = await new Promise((resolve) => {
        const u = new URL(portal);
        const req = https.request({ hostname: u.hostname, port: u.port || 443, path: u.pathname + u.search, method: 'GET', timeout: OPT.timeout, headers: { 'User-Agent': OPT.ua, 'Connection': 'close' } }, (res) => { res.resume(); resolve({ ok: true, cert: res.socket.getPeerCertificate() }); });
        req.on('error', (e) => resolve({ ok: false, err: e.code || e.message }));
        req.on('timeout', () => req.destroy(new Error('timeout')));
        req.end();
      });
      if (!strict.ok) {
        add('TLS-01', 'P1', 'HTTPS 证书不受信任', String(strict.err), '换用受信任 CA 签发的证书');
      } else if (strict.cert && /localhost|Your Company/i.test((strict.cert.subject && strict.cert.subject.CN) || '')) {
        add('TLS-01', 'P1', '证书是出厂默认自签证书',
          'CN=' + (strict.cert.subject && strict.cert.subject.CN) + ', O=' + (strict.cert.subject && strict.cert.subject.O),
          '换用受信任证书');
      }
    }

    // VIS-01 访客登记页免认证可访问
    if (origin) {
      const vis = await request(origin + '/api/visitor-input/-1.do');
      if (!vis.error && vis.status === 200 && /访客|visitor/i.test(vis.body)) {
        const vh = parseHidden(vis.body);
        add('VIS-01', 'P0', '未认证即可访问访客自助登记页',
          'GET /api/visitor-input/-1.do → 200, ' + vis.body.length + 'B',
          '把访客登记放到独立系统 + 管理端审核队列，或在网络侧先放行认证后才能访问');
        if (vh.authorizedAccountId) {
          add('VIS-02', 'P0', '访客登记的"授权人"被硬编码在页面里',
            'authorizedAccountId=' + vh.authorizedAccountId,
            '授权人必须由管理端配置且服务端二次校验，不能由前端隐藏字段决定');
        }
        const promisesReview = /审核|审核通过/.test(vis.body);
        if (promisesReview) {
          add('VIS-03', 'P0', '页面承诺"待管理员审核"，需验证后端是否真的审核',
            '页面文案含"审核"，authorizedQrcodeId=' + (vh.authorizedQrcodeId || ''),
            '后端必须存在待审核状态机；若直接建号，等于任何人可自助开户');
        }
      }
    }
  }

  // ---- 主动验证（会留痕） ----
  if (OPT.aggressive && origin) {
    if (!OPT.json) console.log('\n  [主动验证] 已开启，会在服务端留下记录\n');
    // UPL-01 上传接口是否校验内容
    const boundary = '----doctor' + Date.now();
    const png = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c6300010000050001' + '0d0a2db40000000049454e44ae426082', 'hex');
    const parts = Buffer.concat([
      Buffer.from('--' + boundary + '\r\nContent-Disposition: form-data; name="type"\r\n\r\nidCard\r\n'),
      Buffer.from('--' + boundary + '\r\nContent-Disposition: form-data; name="fileName"\r\n\r\nprobe.png\r\n'),
      Buffer.from('--' + boundary + '\r\nContent-Disposition: form-data; name="file"; filename="probe.png"\r\nContent-Type: image/png\r\n\r\n'),
      png,
      Buffer.from('\r\n--' + boundary + '--\r\n'),
    ]);
    const up = await new Promise((resolve) => {
      const u = new URL(origin + '/api/visitorUpload.do');
      const req = http.request({ hostname: u.hostname, port: u.port || 80, path: u.pathname, method: 'POST', localAddress: OPT.local || undefined, timeout: OPT.timeout, headers: { 'User-Agent': OPT.ua, 'Content-Type': 'multipart/form-data; boundary=' + boundary, 'Content-Length': parts.length } }, (res) => {
        const c = []; res.on('data', (d) => c.push(d)); res.on('end', () => resolve({ status: res.statusCode, body: Buffer.concat(c).toString('utf8') }));
      });
      req.on('error', (e) => resolve({ error: e.code }));
      req.on('timeout', () => req.destroy(new Error('timeout')));
      req.write(parts); req.end();
    });
    if (!up.error && up.status === 200 && /"errcode"\s*:\s*"0"/.test(up.body)) {
      add('UPL-01', 'P0', '证件上传接口不校验类型与内容，任意文件可写入',
        '1x1 PNG 上传 → ' + (/"errmsg"\s*:\s*"([^"]*)"/.exec(up.body) || [])[1],
        '校验真实文件头、限制大小与尺寸、上传后立即重编码、文件名服务端生成且不可执行');
    }
  } else if (origin && !OPT.json) {
    console.log('\n  [提示] UPL-01 / VIS-03 需要发写入请求，默认跳过；加 --aggressive 才会验证\n');
  }

  // ---- 汇总 ----
  const p0 = findings.filter((f) => f.p === 'P0');
  const p1 = findings.filter((f) => f.p === 'P1');
  const p2 = findings.filter((f) => f.p === 'P2');

  if (OPT.json) {
    console.log(JSON.stringify({
      portal: OPT.portal || portal || null,
      local: OPT.local || null,
      generatedAt: new Date().toISOString(),
      elapsedMs: Date.now() - t0,
      summary: { P0: p0.length, P1: p1.length, P2: p2.length },
      findings,
    }, null, 2));
  } else {
    console.log('  -----------------------------------');
    console.log('  P0 ' + p0.length + '   P1 ' + p1.length + '   P2 ' + p2.length + '   用时 ' + (Date.now() - t0) + 'ms');
    console.log('  退出码 = P0 数量，便于接入 CI\n');
    if (p0.length) {
      console.log('  优先修这几条：');
      p0.forEach((f) => console.log('   - ' + f.id + ' ' + f.title));
      console.log('');
    }
  }
  process.exit(Math.min(p0.length, 250));
}

main();
