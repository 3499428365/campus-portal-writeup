#!/usr/bin/env node
/* school-probe.js - 校园网认证环境探测（单文件，零依赖，只读探测）
 * 用法:  node school-probe.js
 *        node school-probe.js --portal <认证地址>
 *        node school-probe.js --out <目录> --timeout 6000
 * 只发 GET，不改系统设置，不需要管理员，不提交任何表单。
 */
"use strict";
const http = require("http");
const https = require("https");
const os = require("os");
const fs = require("fs");
const path = require("path");

const VERSION = "1.0.0";
const ARGV = process.argv.slice(2);
function arg(name, def) { const i = ARGV.indexOf(name); return i >= 0 && ARGV[i + 1] ? ARGV[i + 1] : def; }
const FORCE_PORTAL = arg("--portal", null);
const OUT_DIR = arg("--out", ".");
const TIMEOUT = parseInt(arg("--timeout", "6000"), 10);
const MAX_BODY = 400000;

const R = {
  probe: { tool: "school-probe", version: VERSION, startedAt: new Date().toISOString() },
  env: {}, connectivity: [], portal: null, analysis: null, vendor: [],
  safePaths: [], errors: [], verdict: null
};

function say(s) { console.log(s); }
function note(msg) { R.errors.push(msg); }

function get(u, extra) {
  extra = extra || {};
  return new Promise(function (resolve) {
    var uo;
    try { uo = new URL(u); } catch (e) { return resolve({ url: u, error: "URL 无法解析" }); }
    var isHttps = uo.protocol === "https:";
    var lib = isHttps ? https : http;
    var t0 = Date.now();
    var done = false;
    function finish(o) { if (!done) { done = true; resolve(o); } }
    var req = lib.request({
      hostname: uo.hostname, port: uo.port || (isHttps ? 443 : 80),
      path: uo.pathname + uo.search, method: "GET",
      headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) school-probe/" + VERSION, "Accept": "*/*", "Accept-Language": "zh-CN,zh;q=0.9" },
      timeout: TIMEOUT, rejectUnauthorized: false
    }, function (res) {
      var body = "", n = 0;
      res.on("data", function (c) { n += c.length; if (n <= MAX_BODY) body += c.toString("utf8"); });
      res.on("end", function () {
        finish({ url: u, status: res.statusCode, headers: res.headers, body: body, bytes: n, ms: Date.now() - t0, cert: peekCert(res.socket) });
      });
    });
    req.on("timeout", function () { req.destroy(); finish({ url: u, error: "超时 " + TIMEOUT + "ms", ms: Date.now() - t0 }); });
    req.on("error", function (e) { finish({ url: u, error: (e.code || "") + " " + e.message, ms: Date.now() - t0 }); });
    req.end();
  });
}

function peekCert(sock) {
  try {
    if (!sock || !sock.getPeerCertificate) return null;
    var c = sock.getPeerCertificate();
    if (!c || !c.subject) return null;
    return { cn: c.subject.CN || "", o: c.subject.O || "", issuerO: (c.issuer && c.issuer.O) || "", issuerCN: (c.issuer && c.issuer.CN) || "", validTo: c.valid_to || "" };
  } catch (e) { return null; }
}

function pickHeaders(h) {
  var out = {};
  ["server", "x-powered-by", "location", "set-cookie", "content-type", "www-authenticate", "x-frame-options", "via", "x-cache"].forEach(function (k) {
    if (h && h[k] !== undefined) out[k] = String(h[k]).slice(0, 200);
  });
  return out;
}

function title(body) {
  var m = /<title[^>]*>([\s\S]{0,200}?)<\/title>/i.exec(body || "");
  return m ? m[1].replace(/\s+/g, " ").trim() : "";
}

function forms(body) {
  var out = [];
  var re = /<form[^>]*>/gi, m;
  while ((m = re.exec(body || ""))) {
    var tag = m[0];
    var act = /action\s*=\s*["\x27]([^"\x27]*)["\x27]/i.exec(tag);
    var meth = /method\s*=\s*["\x27]([^"\x27]*)["\x27]/i.exec(tag);
    out.push({ action: act ? act[1] : "", method: meth ? meth[1].toUpperCase() : "GET" });
  }
  return out.slice(0, 10);
}

function inputs(body) {
  var out = [], re = /<input\b[^>]*>/gi, m, seen = {};
  while ((m = re.exec(body || ""))) {
    var tag = m[0];
    var reName = /name\s*=\s*["\x27]([^"\x27]*)["\x27]/i.exec(tag);
    var reType = /type\s*=\s*["\x27]([^"\x27]*)["\x27]/i.exec(tag);
    var reVal = /value\s*=\s*["\x27]([^"\x27]*)["\x27]/i.exec(tag);
    var name = reName ? reName[1] : "";
    if (!name || seen[name]) continue;
    seen[name] = 1;
    out.push({ name: name, type: (reType ? reType[1] : "text"), value: (reVal ? reVal[1] : "").slice(0, 60) });
  }
  return out.slice(0, 80);
}

function scripts(body, baseUrl) {
  var out = [], re = /<script[^>]+src\s*=\s*["\x27]([^"\x27]+)["\x27]/gi, m;
  while ((m = re.exec(body || ""))) { try { out.push(new URL(m[1], baseUrl).href); } catch (e) {} }
  return out.slice(0, 20);
}

function apis(body) {
  var out = {}, re = /["\x27](\/[A-Za-z0-9_\-\/\.]+?\.do)["\x27]/g, m;
  while ((m = re.exec(body || ""))) { out[m[1]] = 1; }
  return Object.keys(out).slice(0, 40);
}

function hasCaptcha(body) {
  return /(captcha|verifycode|验证码|checkcode|vcode)/i.test(body || "");
}

function detectVendor(resp) {
  var hay = "";
  if (resp) {
    hay += (resp.url || "") + " ";
    for (var k in (resp.headers || {})) hay += k + ":" + resp.headers[k] + " ";
    hay += (resp.body || "").slice(0, 60000);
  }
  var list = [
    { id: "bossweb", name: "bossWeb / Boss 自助站（深澜系常见）", re: /bossweb|webauth\.do|\/self\/login\.do|pageid=/i },
    { id: "huawei", name: "华为 BRAS / Agile Controller", re: /axe_bras|wlanacname|huawei\.com\/portal|hwportal/i },
    { id: "ruijie", name: "锐捷 ePortal", re: /ruijie|eportal|rgportal|srun_portal/i },
    { id: "srun", name: "深澜 srun", re: /srun|\/site\/srun/i },
    { id: "drcom", name: "Dr.COM 城市热点", re: /drcom|城市热点|0\.0\.0\.0:8080\/portal/i },
    { id: "h3c", name: "H3C iMC / Portal", re: /h3c|imc\/portal|\/portal\.cgi/i },
    { id: "cisco", name: "Cisco / Meraki", re: /cisco|meraki/i },
    { id: "aruba", name: "Aruba ClearPass", re: /aruba|clearpass/i },
    { id: "pfsense", name: "pfSense captive portal", re: /pfsense|captiveportal/i },
    { id: "sophos", name: "Sophos / 通用网关", re: /sophos|unifi|openwrt/i }
  ];
  var hits = [];
  for (var i = 0; i < list.length; i++) { if (list[i].re.test(hay)) hits.push({ id: list[i].id, name: list[i].name }); }
  return hits;
}

const CONNECTIVITY_TARGETS = [
  { name: "小米 generate_204", url: "http://connect.rom.miui.com/generate_204" },
  { name: "安卓 generate_204", url: "http://connectivitycheck.gstatic.com/generate_204" },
  { name: "苹果 captive", url: "http://captive.apple.com/hotspot-detect.html" },
  { name: "华为 generate_204", url: "http://connectivitycheck.platform.hicloud.com/generate_204" },
  { name: "微软 connecttest", url: "http://www.msftconnecttest.com/connecttest.txt" },
  { name: "百度首页", url: "http://www.baidu.com/" }
];

const SAFE_PATHS = ["/api/visitor-input/-1.do", "/self/tologin.do", "/webauth.do", "/portal/portal.cgi", "/eportal/", "/portal/login", "/site/srun/ext/lang/zh_CN.js"];

function collectEnv() {
  var e = {
    os: os.type() + " " + os.release() + " (" + os.arch() + ")",
    node: process.version,
    hostname: os.hostname(),
    time: new Date().toISOString(),
    interfaces: []
  };
  var net = os.networkInterfaces();
  for (var name in net) {
    (net[name] || []).forEach(function (a) {
      var fam = a.family === "IPv4" || a.family === 4;
      if (!fam || a.internal) return;
      e.interfaces.push({ name: name, ip: a.address, mask: a.netmask, mac: a.mac });
    });
  }
  try {
    if (process.platform === "win32") {
      var r = require("child_process").execSync("ipconfig /all", { encoding: "latin1", timeout: 8000 });
      var txt = String(r), dns = [], m;
      var re = /(?:DNS Servers|DNS 服务器)[^:]*:\s*([0-9\.:a-f]+)/gi;
      while ((m = re.exec(txt))) dns.push(m[1]);
      if (dns.length) e.dns = dns.slice(0, 4);
    }
  } catch (err) { note("读取 DNS 失败: " + err.message); }
  return e;
}

function redact(s) {
  s = String(s);
  s = s.replace(/\b(\d{17}[\dXx])\b/g, function (m) { return m.slice(0, 6) + "********" + m.slice(-4); });
  s = s.replace(/\b(1[3-9]\d)\d{4}(\d{4})\b/g, "$1****$2");
  s = s.replace(/\b([0-9a-fA-F]{2}[:-]){4}[0-9a-fA-F]{2}([:-][0-9a-fA-F]{2})?\b/g, function (m) { return m.slice(0, 8) + ":**:**" + m.slice(-3); });
  s = s.replace(/\b(\d{1,3}\.\d{1,3})\.\d{1,3}\.\d{1,3}\b/g, "$1.x.x");
  s = s.replace(/("passwd"|"password"|"pwd")\s*[:=]\s*("[^"]*"|[^,&\s]+)/gi, "$1: ***");
  return s;
}

async function main() {
  say("校园网认证环境探测  v" + VERSION);
  say("------------------------------------------------------------");
  R.env = collectEnv();
  say("本机: " + R.env.os + "  Node " + R.env.node);
  (R.env.interfaces || []).forEach(function (i) { say("  网卡 " + i.name + "  " + i.ip + "  " + i.mac); });
  if (R.env.dns) say("  DNS: " + R.env.dns.join(", "));
  say("");
  say("[1/4] 连通性测试（看是否被劫持到认证页）");
  for (var i = 0; i < CONNECTIVITY_TARGETS.length; i++) {
    var t = CONNECTIVITY_TARGETS[i];
    var r = await get(t.url);
    R.connectivity.push({ name: t.name, status: r.status, location: (r.headers && r.headers.location) || null, server: (r.headers && r.headers.server) || null, ms: r.ms, bytes: r.bytes, error: r.error || null, title: r.body ? title(r.body) : "" });
    var mark = r.error ? ("错误 " + r.error) : ("HTTP " + r.status + ((r.headers && r.headers.location) ? ("  →  " + r.headers.location) : "") + "  " + (r.ms || 0) + "ms");
    say("  " + t.name + ": " + mark);
  }
  var clean = R.connectivity.filter(function (c) { return c.status === 204 || (c.status === 200 && /generate_204|connecttest|hotspot-detect/.test(c.name) && !/登录|认证/.test(c.title || "")); });
  say("");
  say("[2/4] 定位认证入口");
  var portalUrl = FORCE_PORTAL;
  if (!portalUrl) {
    for (var j = 0; j < R.connectivity.length; j++) {
      var c = R.connectivity[j];
      if (c.location && /^https?:\/\//i.test(c.location)) { portalUrl = c.location; break; }
    }
  }
  if (portalUrl) {
    say("  认证入口: " + portalUrl);
    R.portal = { url: portalUrl, source: FORCE_PORTAL ? "--portal 参数指定" : "302 跳转" };
    var pr = await get(portalUrl);
    var info = {
      url: portalUrl, status: pr.status, ms: pr.ms, bytes: pr.bytes,
      title: title(pr.body), headers: pickHeaders(pr.headers), cert: pr.cert || null,
      error: pr.error || null, isHttps: /^https:/i.test(portalUrl),
      forms: forms(pr.body), inputs: inputs(pr.body), scripts: scripts(pr.body, portalUrl),
      apis: apis(pr.body), captcha: hasCaptcha(pr.body), iframes: /<iframe/i.test(pr.body || "")
    };
    R.analysis = info;
    say("  页面: HTTP " + info.status + "  " + (info.bytes || 0) + " 字节  " + (info.ms || 0) + "ms  标题「" + (info.title || "无") + "」");
    if (info.headers && info.headers.server) say("  服务端: " + info.headers.server);
    if (info.cert) say("  证书: CN=" + info.cert.cn + "  O=" + info.cert.o + "  签发者=" + (info.cert.issuerO || info.cert.issuerCN || "-"));
    if (info.forms && info.forms.length) say("  表单: " + info.forms.map(function (f) { return (f.method || "GET") + " " + (f.action || "(当前页)"); }).join(" | "));
    say("  输入框: " + info.inputs.length + " 个" + (info.inputs.length ? (" — " + info.inputs.map(function (x) { return x.name; }).slice(0, 12).join(", ")) : ""));
    say("  验证码: " + (info.captcha ? "疑似有" : "未发现"));
    if (info.apis.length) say("  页面内接口: " + info.apis.slice(0, 8).join(", "));
    R.vendor = detectVendor({ url: portalUrl, headers: pr.headers, body: pr.body });
    if (R.vendor.length) say("  厂商指纹: " + R.vendor.map(function (v) { return v.name; }).join(" / "));
  } else {
    say("  未捕获到 302 跳转" + (clean.length ? "（可能已经可以直接上网）" : "（可能被纯黑洞拦截，或不是 HTTP 重定向式认证）"));
  }
  say("");
  say("[3/4] 试探常见入口（只发 GET，不提交任何表单）");
  if (R.portal) {
    var pu = null;
    try { pu = new URL(R.portal.url); } catch (e) { pu = null; }
    if (pu) {
      for (var k = 0; k < SAFE_PATHS.length; k++) {
        var rr = await get(pu.origin + SAFE_PATHS[k]);
        R.safePaths.push({ path: SAFE_PATHS[k], status: rr.status || null, bytes: rr.bytes || 0, server: (rr.headers && rr.headers.server) || null, contentType: (rr.headers && rr.headers["content-type"]) || null, error: rr.error || null });
        say("  " + SAFE_PATHS[k] + ": " + (rr.error ? rr.error : ("HTTP " + rr.status + "  " + (rr.bytes || 0) + " 字节")));
      }
    }
  } else {
    say("  跳过（没有认证入口地址）");
  }
  say("");
  say("[4/4] 生成报告");
  if (!R.portal && clean.length) { R.verdict = { code: "online", text: "当前可以直接上网（204 正常），没有检测到认证拦截" }; }
  else if (R.portal && R.vendor.length) { R.verdict = { code: "blocked-known", text: "被认证页拦截，识别为 " + R.vendor[0].name }; }
  else if (R.portal) { R.verdict = { code: "blocked-unknown", text: "被认证页拦截，但厂商特征不明确" }; }
  else { R.verdict = { code: "no-response", text: "所有外网请求没有正常响应，可能被完全黑洞拦截或 DNS 未下发" }; }
  say("  结论: " + R.verdict.text);

  R.probe.finishedAt = new Date().toISOString();
  var ts = new Date().toISOString().replace(/[:T]/g, "-").slice(0, 19);
  var base = path.join(OUT_DIR, "probe-" + ts);
  var report = buildReport();
  try {
    fs.writeFileSync(base + ".txt", report, "utf8");
    fs.writeFileSync(base + ".json", JSON.stringify(R, null, 2), "utf8");
    say("");
    say("报告已生成:");
    say("  " + path.resolve(base + ".txt"));
    say("  " + path.resolve(base + ".json"));
    say("");
    say("把这个 .txt 发回给作者即可（已自动脱敏）。");
  } catch (e) {
    say("写文件失败: " + e.message);
    say("---- 报告正文 ----");
    say(report);
  }
}

function buildReport() {
  var out = [];
  function w(s) { out.push(s); }
  w("============================================================");
  w(" 校园网认证环境探测报告");
  w(" 工具 school-probe v" + VERSION + "   生成于 " + new Date().toLocaleString("zh-CN"));
  w(" 已自动脱敏：IP 保留前两段、MAC 中间打码、手机与身份证打码");
  w("============================================================");
  w("");
  w("一、结论");
  w("  " + (R.verdict ? R.verdict.text : "未得出结论"));
  if (R.vendor && R.vendor.length) w("  厂商指纹: " + R.vendor.map(function (v) { return v.name + "(" + v.id + ")"; }).join(", "));
  w("");
  w("二、本机环境");
  w("  系统: " + (R.env.os || "-"));
  w("  Node: " + (R.env.node || "-"));
  (R.env.interfaces || []).forEach(function (i) { w("  网卡: " + i.name + "  " + i.ip + "/" + i.mask); });
  if (R.env.dns) w("  DNS: " + R.env.dns.join(", "));
  w("");
  w("三、连通性测试");
  R.connectivity.forEach(function (c) {
    w("  [" + c.name + "] " + (c.error ? ("错误: " + c.error) : ("HTTP " + c.status + "  " + (c.bytes || 0) + "B  " + (c.ms || 0) + "ms")));
    if (c.server) w("      Server: " + c.server);
    if (c.location) w("      Location: " + c.location);
    if (c.title) w("      Title: " + c.title);
  });
  w("");
  w("四、认证入口与页面");
  if (R.portal) {
    w("  入口: " + R.portal.url);
    w("  来源: " + R.portal.source);
  } else { w("  未捕获到 HTTP 认证入口"); }
  var a = R.analysis;
  if (a) {
    w("  状态: HTTP " + a.status + "  " + (a.bytes || 0) + " 字节  " + (a.ms || 0) + "ms");
    w("  标题: " + (a.title || "(空)"));
    w("  明文HTTP: " + (a.isHttps ? "否（用了HTTPS）" : "是"));
    w("  含 iframe: " + (a.iframes ? "是" : "否"));
    w("  验证码: " + (a.captcha ? "疑似有" : "未发现"));
    if (a.cert) w("  证书: CN=" + a.cert.cn + " O=" + a.cert.o + " 签发者O=" + a.cert.issuerO + " 有效期至=" + a.cert.validTo);
    if (a.headers) { for (var k in a.headers) w("  响应头 " + k + ": " + a.headers[k]); }
    if (a.forms && a.forms.length) { w("  表单:"); a.forms.forEach(function (f) { w("    " + (f.method || "GET") + " " + (f.action || "(当前页)")); }); }
    if (a.inputs && a.inputs.length) {
      w("  输入字段 (" + a.inputs.length + "):");
      a.inputs.forEach(function (x) { w("    name=" + x.name + "  type=" + x.type); });
    }
    if (a.apis && a.apis.length) { w("  页面内 .do 接口: " + a.apis.join(", ")); }
    if (a.scripts && a.scripts.length) { w("  外部脚本:"); a.scripts.forEach(function (s) { w("    " + s); }); }
  }
  w("");
  w("五、常见入口试探");
  R.safePaths.forEach(function (s) { w("  " + s.path + "  " + (s.error ? ("错误: " + s.error) : ("HTTP " + s.status + "  " + s.bytes + "B  " + (s.contentType || ""))) + (s.server ? ("  Server: " + s.server) : "")); });
  if (!R.safePaths.length) w("  （未执行）");
  w("");
  w("六、异常记录");
  if (!R.errors.length) w("  无");
  R.errors.forEach(function (e) { w("  - " + e); });
  w("");
  w("============================================================");
  w(" 回传说明: 把本文件发回给作者即可。不要贴学号密码等个人信息。");
  w("============================================================");
  return redact(out.join("\n") + "\n");
}

main().then(function () { process.exit(0); }).catch(function (e) {
  say("探测过程出错: " + (e && e.stack ? e.stack : e));
  process.exit(1);
});
