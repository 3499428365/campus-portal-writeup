#!/usr/bin/env node
/**
 * redact.js — 贴日志前的脱敏器（零依赖）
 *
 *   node tools/redact.js run.log
 *   type run.log | node tools/redact.js
 *   node tools/redact.js run.log --out run.safe.log
 *   node tools/redact.js run.log --keep-ip 172.18.1.2   # 保留某个地址不脱敏（比如 portal 本身）
 *
 * 替换规则：内网/公网 IPv4、IPv6、MAC、手机号、身份证、邮箱、账号密码字段、长 hex。
 */
'use strict';

const fs = require('node:fs');

const argv = process.argv.slice(2);
const file = argv.find((a) => !a.startsWith('--') && argv[argv.indexOf(a) - 1] !== '--out' && argv[argv.indexOf(a) - 1] !== '--keep-ip');
const outIdx = argv.indexOf('--out');
const outFile = outIdx >= 0 ? argv[outIdx + 1] : null;
const keepIdx = argv.indexOf('--keep-ip');
const keep = keepIdx >= 0 ? argv[keepIdx + 1] : null;
const keepIPs = new Set(
  (keep || '').split(',').map((s) => s.trim()).filter(Boolean)
);

function isPrivate(ip) {
  return /^10\./.test(ip) || /^192\.168\./.test(ip) || /^172\.(1[6-9]|2\d|3[01])\./.test(ip) || /^127\./.test(ip) || /^169\.254\./.test(ip);
}

function maskIP(ip) {
  if (keepIPs.has(ip)) return ip;
  const parts = ip.split('.');
  if (parts.length === 4) return parts[0] + '.' + parts[1] + '.x.x';
  return 'x.x.x.x';
}

const RULES = [
  // 明确的键值对（先处理，信息量最大）
  { re: /(passwd|password|pwd)\s*[=:]\s*"?([^"&\s,}]{1,64})"?/gi, sub: (m, k) => k + '=***' },
  { re: /(passwd|password|pwd)\b\s{1,3}([A-Za-z0-9!@#$%^&*._-]{4,64})/gi, sub: (m, k) => k + '=***' },
  { re: /(userId|accountId|accountMobile|mobile|phone)\s*[=:]\s*"?([^"&\s,}]{4,32})"?/gi, sub: (m, k) => k + '=***' },
  // 身份证 18 位
  { re: /\b\d{6}(19|20)\d{2}(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])\d{3}[\dXx]\b/g, sub: () => 'IDCARD***' },
  // 手机号
  { re: /\b1[3-9]\d{9}\b/g, sub: () => 'PHONE***' },
  // MAC
  { re: /\b([0-9a-f]{2}[:-]){5}[0-9a-f]{2}\b/gi, sub: () => 'MAC***' },
  // 邮箱
  { re: /\b[\w.+-]+@[\w-]+\.[\w.-]{2,}\b/g, sub: () => 'MAIL***' },
  // IPv6（先于 IPv4，避免被 : 干扰）
  { re: /\b([0-9a-f]{0,4}:){2,7}[0-9a-f]{0,4}\b/gi, sub: (m) => (keepIPs.has(m) ? m : 'IPV6***') },
  // IPv4
  { re: /\b(\d{1,3}\.){3}\d{1,3}\b/g, sub: (m) => maskIP(m) },
  // 长 hex（可能是指纹、token）
  { re: /\b[0-9a-f]{32,}\b/gi, sub: () => 'HEX***' },
];

let text;
if (file) {
  text = fs.readFileSync(file, 'utf8');
} else {
  if (process.stdin.isTTY) {
    console.error('用法: node tools/redact.js <日志文件>  或  cat log | node tools/redact.js');
    process.exit(2);
  }
  text = fs.readFileSync(0, 'utf8');
}

let hits = 0;
let out = text;
for (const r of RULES) {
  out = out.replace(r.re, (...args) => { hits++; return r.sub.apply(null, args); });
}

const header = '# redacted by tools/redact.js — ' + new Date().toISOString() + '  替换 ' + hits + ' 处\n';
if (outFile) {
  fs.writeFileSync(outFile, header + out);
  console.error('[+] 已写入 ' + outFile + '（替换 ' + hits + ' 处）');
} else {
  process.stdout.write(header + out);
}
