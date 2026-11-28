#!/usr/bin/env node
// visitor-register.js — 提交访客登记表单，观察服务端是否审核
// 仅用于自查：目标与字段全部来自环境变量
const http = require('http');

const HOST = process.env.PORTAL_HOST || '127.0.0.1';
const PORT = Number(process.env.PORTAL_PORT || 8888);
const PATH = process.env.VISITOR_PATH || '/api/visitor-input.do';

const fields = {
  authorizedQrcodeId: '-1',
  authorizedAccountId: process.env.VISITOR_AUTHORIZER || 'radius_share',
  accountName: process.env.VISITOR_NAME || 'Test User',
  idCardNum: process.env.VISITOR_IDCARD || '',
  linkAddress: process.env.VISITOR_ADDR || '',
  accountMobile: process.env.VISITOR_MOBILE || '',
  accountPwd: process.env.VISITOR_PASS || '',
};

const body = Object.entries(fields).map(([k, v]) => encodeURIComponent(k) + '=' + encodeURIComponent(v)).join('&');

const r = http.request({
  host: HOST, port: PORT, path: PATH, method: 'POST',
  headers: {
    'Content-Type': 'application/x-www-form-urlencoded',
    'Content-Length': Buffer.byteLength(body),
    'User-Agent': 'Mozilla/5.0',
  },
}, (res) => {
  const buf = [];
  res.on('data', (d) => buf.push(d));
  res.on('end', () => {
    const text = Buffer.concat(buf).toString('utf8');
    console.log('status:', res.statusCode);
    console.log('body  :', text.slice(0, 400));
    if (/"errcode"\s*:\s*"0"/.test(text)) {
      console.log('\n[!] 服务端未审核即建号：errmsg 中直接包含可用凭据');
    }
  });
});
r.on('error', (e) => console.log('ERR', e.message));
r.write(body);
r.end();