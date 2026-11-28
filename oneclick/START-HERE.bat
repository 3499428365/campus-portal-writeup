@echo off
setlocal
title School Portal Probe
echo ============================================================
echo   School Portal Probe   (read only / no admin / no changes)
echo ============================================================
echo.
set "SELF=%~f0"
set "GOTO=%~dp0"
set "HERE=%~dp0."

set "TMPJ=%TEMP%\school-probe.ps1"
call :extract
if not exist "%TMPJ%" (
  set "TMPJ=%GOTO%_probe.tmp.ps1"
  call :extract
)
if not exist "%TMPJ%" (
  echo.
  echo [ERROR] Could not unpack the script. Please tell the author.
  pause
  exit /b 1
)

powershell -NoProfile -ExecutionPolicy Bypass -File "%TMPJ%" -Out "%HERE%" %*
set "RC=%ERRORLEVEL%"
del "%TMPJ%" >nul 2>nul
echo.
echo ============================================================
echo  A report named probe-YYYYMMDD-HHMMSS.txt was saved in:
echo  %HERE%
echo  Please send that .txt file back to the author.
echo ============================================================
pause
exit /b %RC%

:extract
powershell -NoProfile -ExecutionPolicy Bypass -Command "$t=Get-Content -Raw -Encoding UTF8 $env:SELF; $k='#__PAY'+'LOAD__'; $i=$t.IndexOf($k); if($i -lt 0){exit 2}; $t.Substring($i+$k.Length) | Set-Content -Encoding UTF8 $env:TMPJ"
exit /b
#__PAYLOAD__
# school-probe.ps1 - 校园网认证环境探测（PowerShell 5.1，只读，无需管理员）
# 用法: powershell -NoProfile -ExecutionPolicy Bypass -File school-probe.ps1 [-Portal <认证地址>] [-Out <目录>] [-Timeout 6000]
param([string]$Portal = "", [string]$Out = ".", [int]$Timeout = 6000)

$ErrorActionPreference = "Continue"
try { [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12 -bor [Net.SecurityProtocolType]::Tls11 -bor [Net.SecurityProtocolType]::Tls } catch {}
[Net.ServicePointManager]::ServerCertificateValidationCallback = { $true }
[Net.ServicePointManager]::DefaultConnectionLimit = 8

$script:Errors = New-Object System.Collections.ArrayList
$script:Version = "1.1.0"
$DQ = [string][char]34
$SQ = [string][char]39
$Q = "[" + $DQ + $SQ + "]"
$NQ = "[^" + $DQ + $SQ + "]"

function Say($s) { Write-Host $s }

function Get-Web {
  param([string]$Url)
  $r = [ordered]@{ url = $Url; status = $null; server = $null; location = $null; type = $null; title = ""; body = ""; bytes = 0; ms = 0; error = $null }
  $sw = [Diagnostics.Stopwatch]::StartNew()
  $resp = $null
  try {
    $req = [Net.HttpWebRequest]::Create($Url)
    $req.Method = "GET"
    $req.AllowAutoRedirect = $false
    $req.Timeout = $Timeout
    $req.ReadWriteTimeout = $Timeout
    $req.UserAgent = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) school-probe/1.0.0"
    $req.Accept = "*/*"
    $resp = $req.GetResponse()
  } catch [Net.WebException] {
    if ($_.Exception.Response) { $resp = $_.Exception.Response }
    else { $r.error = "连接失败: " + $_.Exception.Status + " " + $_.Exception.Message; $r.ms = $sw.ElapsedMilliseconds; return $r }
  } catch {
    $r.error = "连接失败: " + $_.Exception.Message; $r.ms = $sw.ElapsedMilliseconds; return $r
  }
  try {
    $r.status = [int]$resp.StatusCode
    $r.server = $resp.Headers["Server"]
    $r.location = $resp.Headers["Location"]
    $r.type = $resp.ContentType
    $st = $resp.GetResponseStream()
    $ms = New-Object IO.MemoryStream
    $buf = New-Object byte[] 8192
    $total = 0
    while (($n = $st.Read($buf, 0, $buf.Length)) -gt 0) {
      if ($total -lt 400000) { $ms.Write($buf, 0, $n) }
      $total += $n
      if ($total -gt 1500000) { break }
    }
    $r.bytes = $total
    $enc = [Text.Encoding]::UTF8
    if ($r.type -match "gb2312|gbk|gb18030") { try { $enc = [Text.Encoding]::GetEncoding("gb18030") } catch {} }
    $r.body = $enc.GetString($ms.ToArray())
    $m = [regex]::Match($r.body, "(?is)<title[^>]*>(.{0,200}?)</title>")
    if ($m.Success) { $r.title = ($m.Groups[1].Value -replace "[\s\r\n]+", " ").Trim() }
    $resp.Close()
  } catch { $r.error = "读取响应失败: " + $_.Exception.Message }
  $r.ms = $sw.ElapsedMilliseconds
  return $r
}

function Get-Forms($body) {
  $list = New-Object System.Collections.ArrayList
  $patForm = "(?is)<form\b[^>]*>"
  $patAct = "(?i)action\s*=\s*" + $Q + "(" + $NQ + "*)" + $Q
  $patMet = "(?i)method\s*=\s*" + $Q + "(" + $NQ + "*)" + $Q
  foreach ($m in [regex]::Matches("" + $body, $patForm)) {
    $tag = $m.Value
    $act = [regex]::Match($tag, $patAct)
    $met = [regex]::Match($tag, $patMet)
    $a = ""
    if ($act.Success) { $a = $act.Groups[1].Value }
    $me = "GET"
    if ($met.Success) { $me = $met.Groups[1].Value.ToUpper() }
    [void]$list.Add([ordered]@{ action = $a; method = $me })
  }
  return $list
}

function Get-Inputs($body) {
  $list = New-Object System.Collections.ArrayList
  $seen = @{}
  $patInput = "(?is)<input\b[^>]*>"
  $patName = "(?i)name\s*=\s*" + $Q + "(" + $NQ + "*)" + $Q
  $patType = "(?i)type\s*=\s*" + $Q + "(" + $NQ + "*)" + $Q
  foreach ($m in [regex]::Matches("" + $body, $patInput)) {
    $tag = $m.Value
    $nm = [regex]::Match($tag, $patName)
    if (-not $nm.Success) { continue }
    $name = $nm.Groups[1].Value
    if (-not $name) { continue }
    if ($seen.ContainsKey($name)) { continue }
    $seen[$name] = 1
    $ty = [regex]::Match($tag, $patType)
    $t = "text"
    if ($ty.Success) { $t = $ty.Groups[1].Value }
    [void]$list.Add([ordered]@{ name = $name; type = $t })
  }
  return $list
}

function Get-Vendor($text, $server) {
  $hits = New-Object System.Collections.ArrayList
  $rules = @(
    @("bossweb", "bossWeb / Boss 自助站（深澜系常见）", "bossweb|webauth\.do|self/login\.do|pageid="),
    @("huawei", "华为 BRAS / Agile Controller", "axe_bras|wlanacname|huawei\.com/portal|hwportal"),
    @("ruijie", "锐捷 ePortal", "ruijie|eportal|rgportal"),
    @("srun", "深澜 srun", "srun|site/srun"),
    @("drcom", "Dr.COM 城市热点", "drcom|城市热点"),
    @("h3c", "H3C iMC / Portal", "h3c|imc/portal|portal\.cgi"),
    @("cisco", "Cisco / Meraki", "cisco|meraki"),
    @("aruba", "Aruba ClearPass", "aruba|clearpass"),
    @("pfsense", "pfSense captive portal", "pfsense|captiveportal"),
    @("telecom", "中国电信 天翼校园网（enet.10000.gd.cn）", "enet\.10000|天翼校园网|天翼|qs/index\.jsp|netengine|e\.189\.cn|10000\.gd\.cn"),
    @("gateway", "通用网关认证页", "portal|captive|认证")
  )
  foreach ($r in $rules) {
    if (("" + $text -match $r[2]) -or ("" + $server -match $r[2])) { [void]$hits.Add([ordered]@{ id = $r[0]; name = $r[1] }) }
  }
  return $hits
}

function Clean($s) {
  $s = "" + $s
  $s = [regex]::Replace($s, "\b\d{17}[\dXx]\b", "IDCARD********")
  $s = [regex]::Replace($s, "\b1[3-9]\d{6}\d{4}\b", "PHONE****")
  $s = [regex]::Replace($s, "\b[0-9a-fA-F]{2}([:-][0-9a-fA-F]{2}){5}\b", "MAC**:**:**")
  $mask = [System.Text.RegularExpressions.MatchEvaluator]{ param($m) $m.Groups[1].Value + ".x.x" }
  $s = [regex]::Replace($s, "\b(\d{1,3}\.\d{1,3})\.\d{1,3}\.\d{1,3}\b", $mask)
  return $s
}

Say ("校园网认证环境探测 v" + $script:Version + "（只读、不需要管理员）")
Say "------------------------------------------------------------"
$env0 = New-Object System.Collections.ArrayList
[void]$env0.Add("系统: " + [Environment]::OSVersion.VersionString + "   PowerShell " + $PSVersionTable.PSVersion)
[void]$env0.Add("主机: " + $env:COMPUTERNAME)
try {
  $ipcfg = Get-WmiObject Win32_NetworkAdapterConfiguration -Filter "IPEnabled=True" -ErrorAction Stop
  $dnsAll = @()
  foreach ($c in $ipcfg) {
    $ip = @($c.IPAddress | Where-Object { $_ -match "^\d+\.\d+\.\d+\.\d+$" }) -join ","
    if ($ip) { [void]$env0.Add("网卡: " + $c.Description + "  " + $ip + "  MAC=" + $c.MACAddress) }
    if ($c.DNSServerSearchOrder) { $dnsAll += $c.DNSServerSearchOrder }
  }
  if ($dnsAll.Count) { [void]$env0.Add("DNS: " + ((($dnsAll | Select-Object -Unique) -join ", "))) }
} catch {
  [void]$script:Errors.Add("读取网卡信息失败(可忽略): " + $_.Exception.Message)
  $ipc = @(ipconfig)
  foreach ($line in $ipc) { if ($line -match "IPv4|默认网关|Default Gateway") { [void]$env0.Add("ipconfig: " + $line.Trim()) } }
}
foreach ($l in $env0) { Say ("  " + $l) }
Say ""

$targets = @(
  @("小米 generate_204", "http://connect.rom.miui.com/generate_204"),
  @("安卓 generate_204", "http://connectivitycheck.gstatic.com/generate_204"),
  @("苹果 captive", "http://captive.apple.com/hotspot-detect.html"),
  @("华为 generate_204", "http://connectivitycheck.platform.hicloud.com/generate_204"),
  @("微软 connecttest", "http://www.msftconnecttest.com/connecttest.txt"),
  @("百度首页", "http://www.baidu.com/")
)
Say "[1/5] 连通性测试"
$conn = New-Object System.Collections.ArrayList
foreach ($t in $targets) {
  $r = Get-Web $t[1]
  [void]$conn.Add([ordered]@{ name = $t[0]; status = $r.status; server = $r.server; location = $r.location; ms = $r.ms; bytes = $r.bytes; error = $r.error; title = $r.title })
  if ($r.error) { Say ("  " + $t[0] + ": 错误 " + $r.error) }
  elseif ($r.location) { Say ("  " + $t[0] + ": HTTP " + $r.status + "  →  " + $r.location + "  " + $r.ms + "ms") }
  else { Say ("  " + $t[0] + ": HTTP " + $r.status + "  " + $r.ms + "ms") }
}
$clean = @($conn | Where-Object { ($_.status -eq 204) -or (($_.status -eq 200) -and ($_.name -match "generate_204|connecttest|hotspot") -and ($_.title -notmatch "登录|认证")) })
Say ""
Say "[2/5] 定位认证入口"
$portalUrl = $Portal
if (-not $portalUrl) {
  foreach ($c in $conn) { if ($c.location -and ($c.location -match "^https?://")) { $portalUrl = $c.location; break } }
}
$page = $null
$forms = @()
$inputs = @()
$vendor = @()
if ($portalUrl) {
  Say ("  认证入口: " + $portalUrl)
  $page = Get-Web $portalUrl
  Say ("  页面: HTTP " + $page.status + "  " + $page.bytes + " 字节  " + $page.ms + "ms  标题「" + $page.title + "」")
  if ($page.server) { Say ("  服务端: " + $page.server) }
  $hops = 0
  while ($page.status -ge 300 -and $page.status -lt 400 -and $page.location -and $hops -lt 3) {
    $next = $page.location
    if ($next -notmatch "^https?://") {
      try { $next = [Uri]::new([Uri]$portalUrl, $next).AbsoluteUri } catch { break }
    }
    Say ("  跟随跳转 → " + $next)
    $page = Get-Web $next
    $portalUrl = $next
    $hops++
    Say ("  页面: HTTP " + $page.status + "  " + $page.bytes + " 字节  " + $page.ms + "ms  标题「" + $page.title + "」")
    if ($page.server) { Say ("  服务端: " + $page.server) }
  }
  $forms = Get-Forms $page.body
  if ($forms.Count) { Say ("  表单: " + (($forms | ForEach-Object { "" + $_.method + " " + $_.action }) -join " | ")) }
  else { Say "  表单: 未解析到（可能是 JS 动态渲染）" }
  $inputs = Get-Inputs $page.body
  $names = ($inputs | Select-Object -First 12 | ForEach-Object { $_.name }) -join ", "
  if ($inputs.Count) { Say ("  输入框: " + $inputs.Count + " 个 — " + $names) } else { Say "  输入框: 0 个" }
  $captcha = ($page.body -match "(?i)captcha|verifycode|验证码|checkcode|vcode")
  Say ("  验证码: " + $(if ($captcha) { "疑似有" } else { "未发现" }))
  Say ("  明文HTTP: " + $(if ($portalUrl -match "^https:") { "否（HTTPS）" } else { "是" }))
  if ($page.error) { [void]$script:Errors.Add("认证页请求异常: " + $page.error) }
  $vendor = Get-Vendor ($page.body + " " + $portalUrl) $page.server
  if ($vendor.Count) { Say ("  厂商指纹: " + (($vendor | ForEach-Object { $_.name }) -join " / ")) }
} else {
  if ($clean.Count) { Say "  未捕获到 302 跳转（可能已经可以直接上网）" }
  else { Say "  未捕获到 302 跳转（可能被纯黑洞拦截，或认证方式不是 HTTP 重定向）" }
}
Say ""
Say "[3/5] 试探常见入口（只发 GET，不提交任何表单）"
$safe = New-Object System.Collections.ArrayList
if ($portalUrl) {
  $mm = [regex]::Match($portalUrl, "^(https?://[^/]+)")
  $base = $mm.Value
  foreach ($p in @("/api/visitor-input/-1.do", "/self/tologin.do", "/webauth.do", "/portal/portal.cgi", "/eportal/", "/portal/login", "/site/srun/ext/lang/zh_CN.js")) {
    $rr = Get-Web ($base + $p)
    [void]$safe.Add([ordered]@{ path = $p; status = $rr.status; bytes = $rr.bytes; server = $rr.server; error = $rr.error })
    if ($rr.status -eq 200) { [void]$cands.Add([ordered]@{ path = $p; r = $rr }) }
    if ($rr.error) { Say ("  " + $p + ": " + $rr.error) } else { Say ("  " + $p + ": HTTP " + $rr.status + "  " + $rr.bytes + " 字节") }
  }
} else { Say "  跳过（没有认证入口地址）" }

if (($forms.Count -eq 0) -and $cands.Count) {
  foreach ($c in $cands) {
    $f2 = Get-Forms $c.r.body
    $i2 = Get-Inputs $c.r.body
    if (($f2.Count -ge 1) -or ($i2.Count -ge 2)) {
      $page = $c.r; $forms = $f2; $inputs = $i2; $formSrc = $c.path; break
    }
  }
  if ($formSrc) {
    Say ""
    Say ("  补充: 在 " + $formSrc + " 里解析到表单 " + $forms.Count + " 个 / 输入框 " + $inputs.Count + " 个")
    $names2 = ($inputs | Select-Object -First 16 | ForEach-Object { $_.name }) -join ", "
    if ($names2) { Say ("  字段: " + $names2) }
    $captcha = ($page.body -match "(?i)captcha|verifycode|验证码|checkcode|vcode")
    Say ("  验证码: " + $(if ($captcha) { "疑似有" } else { "未发现" }))
    if (-not $vendor.Count) { $vendor = Get-Vendor ($page.body + " " + $portalUrl) $page.server }
  }
}
Say ""
Say ""
Say "[3.5/5] 深挖页面脚本与接口（只发 GET）"
$endpoints = New-Object System.Collections.ArrayList
$epres = New-Object System.Collections.ArrayList
$scriptText = ""
$base0 = ""
if ($portalUrl) { $m0 = [regex]::Match($portalUrl, "^(https?://[^/]+)"); $base0 = $m0.Value }
$srcs = @()
if ($page) {
  $patS = "(?i)<script[^>]+src\s*=\s*" + $Q + "(" + $NQ + "+)" + $Q
  foreach ($m in [regex]::Matches($page.body, $patS)) { $srcs += $m.Groups[1].Value }
}
foreach ($s in ($srcs | Select-Object -First 6)) {
  $u = $s
  if ($u -notmatch "^https?://") { $u = $base0 + "/" + $u.TrimStart("/") }
  if ($base0 -and ($u -notmatch ("^" + [regex]::Escape($base0)))) { continue }
  $jr = Get-Web $u
  if (-not $jr.error) { $scriptText = $scriptText + " " + $jr.body; Say ("  JS " + $s + "  " + $jr.bytes + "B") }
}
$scan = ""
if ($page) { $scan = $page.body }
$scan = $scan + " " + $scriptText
$patEp = "[" + $DQ + $SQ + "](/[A-Za-z0-9_\-/.]+\.(?:jsp|do|action|json))[" + $DQ + $SQ + "]"
foreach ($m in [regex]::Matches($scan, $patEp)) { [void]$endpoints.Add($m.Groups[1].Value) }
$endpoints = @($endpoints | Select-Object -Unique)
Say ("  发现接口 " + $endpoints.Count + " 个")
foreach ($e in ($endpoints | Select-Object -First 12)) {
  if (-not $base0) { break }
  $er = Get-Web ($base0 + $e)
  [void]$epres.Add([ordered]@{ path = $e; status = $er.status; bytes = $er.bytes; error = $er.error })
  if ($er.error) { Say ("  " + $e + ": " + $er.error) } else { Say ("  " + $e + ": HTTP " + $er.status + "  " + $er.bytes + "B") }
}

Say ""
Say "[4/5] 缺陷自查与网速基线"
$issues = New-Object System.Collections.ArrayList
function AddIssue($sev, $id, $txt) { [void]$script:issues.Add([ordered]@{ sev = $sev; id = $id; txt = $txt }) }
$allBody = ""
if ($page) { $allBody = $page.body }
if ($cands) { foreach ($c in $cands) { if ($c.r.bytes -lt 300000) { $allBody = $allBody + " " + $c.r.body } } }
$hasPwd = ($allBody -match '(?i)type\s*=\s*.{0,3}password')
$isHttps = ($portalUrl -match "^https:")
if ($portalUrl -and (-not $isHttps)) { AddIssue "P1" "AUTH-03" "认证页走明文 HTTP，同网段可嗅探登录凭据" }
if ($page -and ($page.bytes -gt 200)) {
  if ($hasPwd -and (-not ($allBody -match "(?i)captcha|verifycode|验证码|checkcode|vcode"))) { AddIssue "P1" "AUTH-01" "登录表单有密码框但未见验证码，可被自动化撞库/枚举账号" }
  if ($hasPwd -and ($allBody -match "(?i)isbindmac|bindmac|recordmac")) { AddIssue "P2" "AUTH-02" "存在绑定 MAC / 无感认证字段，一次认证可能长期免认" }
  if ($page.body -match "(?i)authorizedAccountId|radius_share") { AddIssue "P0" "VIS-02" "访客登记授权人字段前端硬编码，提交即可能直接建号" }
  if ($page.body -match "(?i)审核通过|待审核") { AddIssue "P1" "VIS-03" "页面承诺人工审核，是否真审核需实测" }
  if ($page.body -match "(?i)uploadpic|upload\.do") { AddIssue "P2" "UPL-01" "存在文件上传接口，需检查鉴权与类型校验" }
}
foreach ($s in $safe) {
  if (($s.path -match "visitor-input") -and ($s.status -eq 200) -and ($s.bytes -gt 1000)) { AddIssue "P0" "VIS-01" ("访客登记页未认证即可访问（HTTP 200, " + $s.bytes + "B）") }
}
if ($page -and ($page.server -match "\d+\.\d+")) { AddIssue "P2" "INFO-01" ("Server 头泄露版本: " + $page.server) }
if ($isHttps) {
  $oldCb = [Net.ServicePointManager]::ServerCertificateValidationCallback
  try {
    [Net.ServicePointManager]::ServerCertificateValidationCallback = $null
    $rq0 = [Net.HttpWebRequest]::Create($portalUrl); $rq0.Method = "GET"; $rq0.Timeout = $Timeout
    try { $rs0 = $rq0.GetResponse(); $rs0.Close() } catch { AddIssue "P2" "TLS-01" "HTTPS 证书未通过系统校验（自签或默认证书）" }
  } catch {} finally { [Net.ServicePointManager]::ServerCertificateValidationCallback = $oldCb }
}
$p0 = @($issues | Where-Object { $_.sev -eq "P0" }).Count
Say ("  自查: " + $issues.Count + " 条，其中 P0 " + $p0 + " 条")
foreach ($it in $issues) { Say ("   [" + $it.sev + "] " + $it.id + " " + $it.txt) }
Say ""
Say "  测速（超过 12 秒或 5MB 即停）"
$bench = [ordered]@{ dns = $null; httpMs = $null; bytes = 0; ms = 0; mbps = $null; err = "" }
$swb = [Diagnostics.Stopwatch]::StartNew()
try { $null = Resolve-DnsName www.baidu.com -Type A -ErrorAction Stop; $bench.dns = $swb.ElapsedMilliseconds } catch { $bench.err = $bench.err + "DNS解析失败 " }
$hb = Get-Web "http://www.baidu.com/"
if ($hb.error) { $bench.err = $bench.err + "HTTP不通 " } else { $bench.httpMs = $hb.ms }
try {
  $bu = "http://mirrors.aliyun.com/ubuntu/ls-lR.gz"
  $rq1 = [Net.HttpWebRequest]::Create($bu); $rq1.Timeout = $Timeout; $rq1.ReadWriteTimeout = 8000; $rq1.UserAgent = "school-probe/1.0"
  $sw1 = [Diagnostics.Stopwatch]::StartNew()
  $rs1 = $rq1.GetResponse(); $st1 = $rs1.GetResponseStream(); $buf1 = New-Object byte[] 65536; $tot1 = 0
  while (($tot1 -lt 5000000) -and ($sw1.ElapsedMilliseconds -lt 12000)) { $n1 = $st1.Read($buf1, 0, $buf1.Length); if ($n1 -le 0) { break }; $tot1 = $tot1 + $n1 }
  $rs1.Close(); $bench.bytes = $tot1; $bench.ms = $sw1.ElapsedMilliseconds
  if ($bench.ms -gt 0) { $bench.mbps = [math]::Round(($tot1 * 8 / 1000000) / ($bench.ms / 1000), 2) }
} catch { $bench.err = $bench.err + "下载测速失败 " }
if ($null -ne $bench.mbps) { Say ("  下载: " + $bench.mbps + " Mbps（" + [math]::Round($bench.bytes / 1048576, 2) + " MB / " + $bench.ms + " ms）") } else { Say "  下载: 不可测" }
Say ("  DNS: " + $(if ($null -ne $bench.dns) { [string]$bench.dns + "ms" } else { "失败" }) + "   HTTP首包: " + $(if ($null -ne $bench.httpMs) { [string]$bench.httpMs + "ms" } else { "失败" }))

Say "[5/5] 生成报告"
$verdict = ""
if ((-not $portalUrl) -and $clean.Count) { $verdict = "当前可以直接上网（204 正常），没有检测到认证拦截" }
elseif ($portalUrl -and $vendor.Count) { $vn = ($vendor | Where-Object { $_.name } | Select-Object -First 1).name; $verdict = "被认证页拦截，识别为 " + $(if ($vn) { $vn } else { "未知厂商" }) }
elseif ($portalUrl) { $verdict = "被认证页拦截，但厂商特征不明确" }
else { $verdict = "所有外网请求没有正常响应，可能被完全黑洞拦截或 DNS 未下发" }
Say ("  结论: " + $verdict)

$rep = New-Object System.Collections.ArrayList
function W($s) { [void]$rep.Add("" + $s) }
W "============================================================"
W " 校园网认证环境探测报告"
W (" 工具 school-probe v" + $script:Version + "   生成于 " + (Get-Date -Format "yyyy-MM-dd HH:mm:ss"))
W " 已自动脱敏：IP 保留前两段、MAC 打码、手机与身份证打码"
W "============================================================"
W ""
W "一、结论"
W ("  " + $verdict)
if ($vendor.Count) { W ("  厂商指纹: " + (($vendor | ForEach-Object { "" + $_.name + "(" + $_.id + ")" }) -join ", ")) }
W ""
W "二、本机环境"
foreach ($l in $env0) { W ("  " + $l) }
W ""
W "三、连通性测试"
foreach ($c in $conn) {
  if ($c.error) { W ("  [" + $c.name + "] 错误: " + $c.error) } else { W ("  [" + $c.name + "] HTTP " + $c.status + "  " + $c.bytes + "B  " + $c.ms + "ms") }
  if ($c.server) { W ("      Server: " + $c.server) }
  if ($c.location) { W ("      Location: " + $c.location) }
  if ($c.title) { W ("      Title: " + $c.title) }
}
W ""
W "四、认证入口与页面"
if ($portalUrl) { W ("  入口: " + $portalUrl) } else { W "  未捕获到 HTTP 认证入口" }
if ($page) {
  W ("  状态: HTTP " + $page.status + "  " + $page.bytes + " 字节  " + $page.ms + "ms")
  W ("  标题: " + $page.title)
  if ($page.server) { W ("  服务端: " + $page.server) }
  if ($page.type) { W ("  内容类型: " + $page.type) }
  if ($forms.Count) { W ("  表单: " + (($forms | ForEach-Object { "" + $_.method + " " + $_.action }) -join " | ")) }
  if ($inputs.Count) {
    W ("  输入字段 (" + $inputs.Count + "):")
    foreach ($i in $inputs) { W ("    name=" + $i.name + "  type=" + $i.type) }
  }
  $apis = @()
  $patApi = "[" + $DQ + $SQ + "](/[A-Za-z0-9_\-/\.]+?\.do)[" + $DQ + $SQ + "]"
  foreach ($m in [regex]::Matches($page.body, $patApi)) { $apis += $m.Groups[1].Value }
  $apis = @($apis | Select-Object -Unique)
  if ($apis.Count) { W ("  页面内 .do 接口: " + ($apis -join ", ")) }
  $js = @()
  $patJs = "(?i)<script[^>]+src\s*=\s*" + $Q + "(" + $NQ + "+)" + $Q
  foreach ($m in [regex]::Matches($page.body, $patJs)) { $js += $m.Groups[1].Value }
  if ($js.Count) { W "  外部脚本:"; foreach ($s in ($js | Select-Object -First 10)) { W ("    " + $s) } }
}
W ""
W "五、常见入口试探"
if ($safe.Count) { foreach ($s in $safe) { if ($s.error) { W ("  " + $s.path + "  错误: " + $s.error) } else { W ("  " + $s.path + "  HTTP " + $s.status + "  " + $s.bytes + "B") } } } else { W "  （未执行）" }
W ""
W ""
W "  接口地图（从页面与 JS 中提取，仅 GET）"
if ($epres.Count) { foreach ($e in $epres) { if ($e.error) { W ("    " + $e.path + "  错误: " + $e.error) } else { W ("    " + $e.path + "  HTTP " + $e.status + "  " + $e.bytes + "B") } } } else { W "    未提取到" }

W ""
W "六、缺陷自查"
if ($issues.Count) { foreach ($it in $issues) { W ("  [" + $it.sev + "] " + $it.id + "  " + $it.txt) } } else { W "  未发现明显缺陷（或页面信息不足以判断）" }
W ""
W "七、网速基线"
W ("  DNS 解析: " + $(if ($null -ne $bench.dns) { [string]$bench.dns + "ms" } else { "失败/超时" }))
W ("  HTTP 首包: " + $(if ($null -ne $bench.httpMs) { [string]$bench.httpMs + "ms" } else { "失败/超时" }))
if ($null -ne $bench.mbps) { W ("  下载速度: " + $bench.mbps + " Mbps（采样 " + [math]::Round($bench.bytes / 1048576, 2) + " MB / " + $bench.ms + " ms）") } else { W "  下载速度: 不可测（认证前通常全被拦截）" }
if ($bench.err) { W ("  异常: " + $bench.err) }
W ""

W "八、异常记录"
if ($script:Errors.Count -eq 0) { W "  无" } else { foreach ($e in $script:Errors) { W ("  - " + $e) } }
W ""
W "============================================================"
W " 回传说明: 把本文件发回给作者即可。不要贴学号密码等个人信息。"
W "============================================================"

$nl = [Environment]::NewLine
$text = Clean ($rep -join $nl)
$stamp = Get-Date -Format "yyyyMMdd-HHmmss"
$outDir = $Out ; if ($outDir) { $outDir = $outDir.TrimEnd([char]92) }
if (-not (Test-Path $outDir)) { $outDir = "." }
$full = (Resolve-Path $outDir).Path
$file = Join-Path $full ("probe-" + $stamp + ".txt")
try {
  [IO.File]::WriteAllText($file, $text, (New-Object Text.UTF8Encoding($true)))
  Say ""
  Say "报告已生成:"
  Say ("  " + $file)
  Say ""
  Say "把这个 .txt 发回给作者即可（已自动脱敏）。"
} catch {
  Say ("写文件失败: " + $_.Exception.Message)
  Say "---- 报告正文 ----"
  Say $text
}
