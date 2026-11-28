#!/usr/bin/env node
/**
 * net-bench.js —— 网络体检 / 认证前后对比
 * 零依赖，Node 16+。
 *
 *   node net-bench.js                          # 用默认出口
 *   node net-bench.js --local 172.18.233.22    # 绑定源地址（强制走 Wi-Fi）
 *   node net-bench.js --save base.json         # 存档作为基线
 *   node net-bench.js --compare base.json      # 与基线对比
 *   node net-bench.js --json                   # 只输出 JSON
 */
const net = require('net');
const http = require('http');
const dns = require('dns');
const fs = require('fs');

const args = process.argv.slice(2);
const arg = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 && args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : d; };
const has = k => args.includes('--' + k);

const LOCAL = arg('local', null) || undefined;
const TIMEOUT = Number(arg('timeout', 4000));
const DOWN_SEC = Number(arg('seconds', 5));
const SAVE = arg('save', null);
const COMPARE = arg('compare', null);
const JSON_ONLY = has('json');
const PORTAL = arg('portal', null);   // 例：--portal 10.0.0.2:8080 （校内认证服务器，用于测内网 RTT）
const SOURCE = arg('source', null);   // 下载源：aliyun | tuna | ustc

const MIRRORS = {
  aliyun: 'http://mirrors.aliyun.com/ubuntu/ls-lR.gz',
  tuna: 'http://mirrors.tuna.tsinghua.edu.cn/ubuntu/ls-lR.gz',
  ustc: 'http://mirrors.ustc.edu.cn/ubuntu/ls-lR.gz',
};
const DL_URLS = SOURCE ? [MIRRORS[SOURCE] || SOURCE] : [MIRRORS.aliyun, MIRRORS.tuna, MIRRORS.ustc];

const now = () => Number(process.hrtime.bigint()) / 1e6;
const round = (n, p = 0) => (n === null || n === undefined ? null : Number(n.toFixed(p)));

function tcpPing(host, port) {
  return new Promise(resolve => {
    const t0 = now();
    const s = net.connect({ host, port, localAddress: LOCAL, timeout: TIMEOUT });
    const done = ok => { s.destroy(); resolve(ok ? round(now() - t0, 1) : null); };
    s.once('connect', () => done(true));
    s.once('timeout', () => done(false));
    s.once('error', () => done(false));
  });
}

function dnsTime(domain, server) {
  return new Promise(resolve => {
    const t0 = now();
    const resolver = new dns.Resolver({ timeout: TIMEOUT, tries: 1 });
    if (server) resolver.setServers([server]);
    resolver.resolve4(domain, (err, addrs) => {
      resolve(err ? null : { ms: round(now() - t0, 1), count: addrs.length });
    });
  });
}

function httpProbe(url) {
  return new Promise(resolve => {
    const t0 = now();
    const opts = { timeout: TIMEOUT, headers: { 'User-Agent': 'net-bench/1.0' } };
    if (LOCAL) opts.localAddress = LOCAL;
    const req = http.get(url, opts, res => {
      const ttfb = round(now() - t0, 1);
      let bytes = 0;
      res.on('data', c => { bytes += c.length; });
      res.on('end', () => resolve({ status: res.statusCode, ttfb, bytes }));
      res.on('error', () => resolve({ status: res.statusCode, ttfb, bytes, error: true }));
    });
    req.on('timeout', () => { req.destroy(); resolve({ status: null, ttfb: null, bytes: 0, error: true }); });
    req.on('error', () => resolve({ status: null, ttfb: null, bytes: 0, error: true }));
  });
}

function download(url, seconds) {
  return new Promise(resolve => {
    const t0 = now();
    let bytes = 0, first = null, finished = false;
    const opts = { timeout: TIMEOUT, headers: { 'User-Agent': 'net-bench/1.0' } };
    if (LOCAL) opts.localAddress = LOCAL;
    const finish = (reason) => {
      if (finished) return;
      finished = true;
      const secs = (now() - t0) / 1000;
      try { req.destroy(); } catch (e) {}
      resolve({
        mbps: secs > 0 ? round((bytes * 8) / secs / 1e6, 2) : null,
        bytes,
        seconds: round(secs, 2),
        ttfb: first === null ? null : round(first - t0, 1),
        reason
      });
    };
    const req = http.get(url, opts, res => {
      if (res.statusCode >= 300) { res.resume(); return finish('status ' + res.statusCode); }
      res.on('data', c => {
        if (first === null) first = now();
        bytes += c.length;
      });
      res.on('end', () => finish('complete'));
    });
    req.on('timeout', () => finish('timeout'));
    req.on('error', e => finish('error ' + (e.code || '')));
    setTimeout(() => finish('limit'), seconds * 1000);
  });
}

function ipv6Check() {
  return new Promise(resolve => {
    const t0 = now();
    const s = net.connect({ host: '2400:3200::1', port: 53, timeout: TIMEOUT });
    const done = ok => { s.destroy(); resolve(ok ? round(now() - t0, 1) : null); };
    s.once('connect', () => done(true));
    s.once('timeout', () => done(false));
    s.once('error', () => done(false));
  });
}

function table(rows) {
  const w1 = Math.max(...rows.map(r => r.k.length)) + 2;
  const w2 = 20;
  for (const r of rows) {
    const v = r.v === null || r.v === undefined ? 'FAIL' : String(r.v);
    const status = r.v === null || r.v === undefined ? 'X' : 'OK';
    if (JSON_ONLY) continue;
    console.log('  ' + r.k.padEnd(w1) + v.padEnd(w2) + status);
  }
}

(async () => {
  const R = { at: new Date().toISOString(), local: LOCAL || 'default' };

  // 1. 是否被 portal 拦截
  const cap = [];
  for (const u of ['http://connect.rom.miui.com/generate_204', 'http://www.gstatic.com/generate_204']) {
    cap.push(await httpProbe(u));
  }
  const blocked = cap.some(c => c.status === 302 || (c.status && c.status !== 204));
  const online = cap.some(c => c.status === 204);
  R.captive = { online, blocked, probes: cap.map(c => ({ status: c.status, ttfb: c.ttfb })) };

  // 2. DNS
  const dnsRows = [];
  for (const d of ['www.baidu.com', 'www.bilibili.com', 'www.taobao.com', 'www.qq.com']) {
    dnsRows.push({ domain: d, ...(await dnsTime(d)) });
  }
  R.dns = { rows: dnsRows, avg: round(dnsRows.filter(x => x.ms).reduce((a, b, _, arr) => a + b.ms / arr.length, 0), 1) };

  // 3. TCP 握手 RTT
  const tcpRows = [];
  const tcpTargets = [['www.baidu.com', 443], ['www.qq.com', 443], ['www.taobao.com', 443]];
  if (PORTAL) {
    const m = /^(.+?)(?::(\d+))?$/.exec(PORTAL);
    if (m) tcpTargets.push([m[1], Number(m[2] || 80)]);
  }
  for (const [host, port] of tcpTargets) {
    tcpRows.push({ target: host + ':' + port, ms: await tcpPing(host, port) });
  }
  const okTcp = tcpRows.filter(x => x.ms);
  R.tcp = { rows: tcpRows, avg: okTcp.length ? round(okTcp.reduce((a, b) => a + b.ms, 0) / okTcp.length, 1) : null };

  // 4. 下载吞吐
  let dl = null;
  const tried = [];
  for (const url of DL_URLS) {
    dl = await download(url, DOWN_SEC);
    tried.push({ url, mbps: dl.mbps, reason: dl.reason });
    if (dl.mbps && dl.mbps > 0.2) break;
  }
  R.download = dl;
  R.downloadSources = tried.map((t) => t.url);

  // 5. IPv6
  R.ipv6 = { tcp53: await ipv6Check() };

  if (!JSON_ONLY) {
    console.log('');
    console.log('  network bench   源地址: ' + R.local + '   时间: ' + R.at);
    console.log('  ' + '-'.repeat(52));
    console.log('  [portal]  ' + (online ? '未拦截 / 已认证 (204)' : blocked ? '被拦截：' + (cap[0].status || 'ERR') + ' 302 -> 需要认证' : '不通'));
    console.log('');
    console.log('  DNS 解析 (ms)');
    table(dnsRows.map(r => ({ k: r.domain, v: r.ms })));
    console.log('  平均 ' + R.dns.avg + ' ms');
    console.log('');
    console.log('  TCP 握手 (ms)');
    table(tcpRows.map(r => ({ k: r.target, v: r.ms })));
    console.log('  平均 ' + R.tcp.avg + ' ms');
    console.log('');
    console.log('  下载吞吐  ' + (dl.mbps === null ? 'FAIL' : dl.mbps + ' Mbps') +
      '   已传 ' + (dl.bytes / 1048576).toFixed(2) + ' MB / ' + dl.seconds + ' s   首字节 ' + dl.ttfb + ' ms  (' + dl.reason + ')');
    console.log('  IPv6      ' + (R.ipv6.tcp53 === null ? 'FAIL（无 IPv6 出口）' : R.ipv6.tcp53 + ' ms 到 [2400:3200::1]:53'));
    console.log('');
  }

  if (SAVE) { fs.writeFileSync(SAVE, JSON.stringify(R, null, 2)); if (!JSON_ONLY) console.log('  已存基线: ' + SAVE); }

  if (COMPARE && fs.existsSync(COMPARE)) {
    const B = JSON.parse(fs.readFileSync(COMPARE, 'utf8'));
    const delta = (a, b) => (a === null || b === null || b === undefined ? 'n/a' : (a - b >= 0 ? '+' : '') + round(a - b, 1));
    if (!JSON_ONLY) {
      console.log('  对比基线 ' + B.at + '  (本机 ' + B.local + ')');
      console.log('  ' + '-'.repeat(52));
      console.log('  DNS 平均      ' + B.dns.avg + ' -> ' + R.dns.avg + ' ms   ' + delta(R.dns.avg, B.dns.avg));
      console.log('  TCP 平均      ' + B.tcp.avg + ' -> ' + R.tcp.avg + ' ms   ' + delta(R.tcp.avg, B.tcp.avg));
      console.log('  下载          ' + B.download.mbps + ' -> ' + R.download.mbps + ' Mbps  ' + delta(R.download.mbps, B.download.mbps));
      console.log('  portal        ' + (B.captive.online ? '在线' : '被拦') + ' -> ' + (R.captive.online ? '在线' : '被拦'));
      console.log('');
    }
  } else if (JSON_ONLY) {
    console.log(JSON.stringify(R, null, 2));
  }
})();
