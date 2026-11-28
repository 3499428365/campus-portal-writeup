param(
    [string]$PortalUrl = "",
    [string]$LocalIp = "",
    [switch]$DryRun
)
$ErrorActionPreference = "Stop"
try { [Console]::OutputEncoding = [System.Text.Encoding]::UTF8 } catch {}

function Step($m){ Write-Host ("[*] " + $m) }
function Ok($m){ Write-Host ("[+] " + $m) -ForegroundColor Green }
function Warn($m){ Write-Host ("[!] " + $m) -ForegroundColor Yellow }
function Fail($m){ Write-Host ("[-] " + $m) -ForegroundColor Red }

$UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"
$script:cookies = New-Object System.Net.CookieContainer
$script:localIpObj = $null
$script:log = @()

function Log($k,$v){ $script:log += ("{0} = {1}" -f $k,$v) }

function Find-Wlan {
    $cands = @()
    foreach ($a in (Get-CimInstance Win32_NetworkAdapterConfiguration -Filter "IPEnabled=TRUE")) {
        $v4 = @($a.IPAddress | Where-Object { $_ -match '^\d+\.\d+\.\d+\.\d+$' })
        if ($v4.Count -eq 0) { continue }
        if (-not $a.DefaultIPGateway -or $a.DefaultIPGateway.Count -eq 0) { continue }
        $na = Get-CimInstance Win32_NetworkAdapter -Filter ("Index=" + $a.InterfaceIndex) -ErrorAction SilentlyContinue
        $name = ""
        if ($na) { $name = "" + $na.NetConnectionID + " " + $na.Name }
        $score = 0
        if ($name -match 'WLAN|Wi-?Fi|Wireless|无线') { $score += 10 }
        if ($v4[0] -like '169.254.*') { $score -= 5 }
        $cands += [pscustomobject]@{ Ip=$v4[0]; Mac=$a.MACAddress; Name=$name.Trim(); Score=$score }
    }
    if ($cands.Count -eq 0) { return $null }
    return ($cands | Sort-Object Score -Descending | Select-Object -First 1)
}

function New-Req($url,$method,$body,$ctype) {
    $req = [System.Net.HttpWebRequest]::Create($url)
    $req.Method = $method
    $req.UserAgent = $UA
    $req.CookieContainer = $script:cookies
    $req.AllowAutoRedirect = $false
    $req.Timeout = 15000
    $req.ReadWriteTimeout = 15000
    $req.Proxy = $null
    if ($script:localIpObj) {
        $req.ServicePoint.BindIPEndPointDelegate = [System.Net.BindIPEndPoint]{
            param($sp, $remote, $retry)
            return (New-Object System.Net.IPEndPoint($script:localIpObj, 0))
        }
    }
    if ($body) {
        $bytes = [System.Text.Encoding]::UTF8.GetBytes($body)
        $req.ContentType = $ctype
        $req.ContentLength = $bytes.Length
        $s = $req.GetRequestStream()
        $s.Write($bytes, 0, $bytes.Length)
        $s.Close()
    }
    try {
        $res = $req.GetResponse()
    } catch [System.Net.WebException] {
        if ($_.Exception.Response) { $res = $_.Exception.Response } else { throw }
    }
    $code = [int]$res.StatusCode
    $loc = $res.Headers["Location"]
    $sr = New-Object System.IO.StreamReader($res.GetResponseStream(), [System.Text.Encoding]::UTF8)
    $text = $sr.ReadToEnd()
    $sr.Close()
    $res.Close()
    return [pscustomobject]@{ Code=$code; Location=$loc; Body=$text }
}

function Discover-Portal($ip,$mac) {
    $probes = @(
        "http://connect.rom.miui.com/generate_204",
        "http://www.gstatic.com/generate_204",
        "http://captive.apple.com/hotspot-detect.html"
    )
    foreach ($p in $probes) {
        try { $r = New-Req $p "GET" $null $null } catch { continue }
        if ($r.Code -eq 204 -or ($r.Code -eq 200 -and $r.Body.Length -lt 400)) {
            return [pscustomobject]@{ Already=$true; Url=$null }
        }
        if ($r.Location) {
            if ($r.Location -match 'webauth\.do') {
                return [pscustomobject]@{ Already=$false; Url=$r.Location }
            }
            return [pscustomobject]@{ Already=$false; Url=$r.Location }
        }
    }
    return [pscustomobject]@{ Already=$true; Url=$null }
}

function Parse-Hidden($html) {
    $h = @{}
    foreach ($m in [regex]::Matches($html, '<input[^>]*>')) {
        $tag = $m.Value
        $n = [regex]::Match($tag, 'name\s*=\s*"([^"]*)"')
        if (-not $n.Success) { continue }
        $v = [regex]::Match($tag, 'value\s*=\s*"([^"]*)"')
        $h[$n.Groups[1].Value] = $(if ($v.Success) { $v.Groups[1].Value } else { "" })
    }
    return $h
}

function Make-IdCard {
    $prefix = "441203"
    $y = 1990 + (Get-Random -Minimum 0 -Maximum 12)
    $mo = Get-Random -Minimum 1 -Maximum 13
    $d = Get-Random -Minimum 1 -Maximum 29
    $seq = (Get-Random -Minimum 100 -Maximum 999)
    $body = ("{0}{1:d4}{2:d2}{3:d2}{4:d3}" -f $prefix,$y,$mo,$d,$seq)
    $w = @(7,9,10,5,8,4,2,1,6,3,7,9,10,5,8,4,2)
    $c = @('1','0','X','9','8','7','6','5','4','3','2')
    $sum = 0
    for ($i=0; $i -lt 17; $i++) { $sum += ([int][string]$body[$i]) * $w[$i] }
    return ($body + $c[$sum % 11])
}

function Random-Name {
    $surnames = @(0x5F20,0x738B,0x674E,0x8D75,0x5218,0x9648,0x6768,0x9EC4)
    $givens = @(0x4F1F,0x5F3A,0x78CA,0x5A1C,0x6D0B,0x654F,0x96EA,0x742A)
    $s = [char](Get-Random -InputObject $surnames)
    $g = [char](Get-Random -InputObject $givens)
    return ("" + $s + $g)
}

# ---------------- main ----------------
Write-Host ""
Write-Host "  Portal 一键认证助手" -ForegroundColor Cyan
Write-Host "  --------------------" -ForegroundColor DarkGray

$info = $null
if (-not $LocalIp) {
    Step "识别无线网卡"
    $info = Find-Wlan
    if (-not $info) { Fail "没找到带默认网关的无线网卡，检查 WiFi 是否已连接"; exit 1 }
    Ok ("网卡: " + $info.Name)
    Ok ("地址: " + $info.Ip + "  MAC: " + $info.Mac)
    $LocalIp = $info.Ip
} else {
    Step ("使用指定地址 " + $LocalIp)
}
$script:localIpObj = [System.Net.IPAddress]::Parse($LocalIp)

if (-not $PortalUrl) {
    Step "探测是否已联网"
    $d = Discover-Portal $LocalIp $null
    if ($d.Already) { Ok "当前已经可以上网，无需认证"; exit 0 }
    $PortalUrl = $d.Url
    if (-not $PortalUrl) { Fail "没抓到认证跳转地址"; exit 1 }
}
Ok ("认证地址: " + $PortalUrl)

$u = [System.Uri]$PortalUrl
$origin = $u.GetLeftPart([System.UriPartial]::Authority)
$query = $u.Query.TrimStart('?')

Step "抓取认证页"
$page = New-Req ($origin + "/webauth.do?" + $query) "GET" $null $null
if ($page.Code -ne 200) { Fail ("认证页返回 " + $page.Code); exit 1 }
$hidden = Parse-Hidden $page.Body
Ok ("隐藏字段 " + $hidden.Count + " 个: " + (($hidden.Keys | Sort-Object) -join ", "))

$name   = Random-Name
$idcard = Make-IdCard
$mobile = "1" + (Get-Random -Minimum 3 -Maximum 9) + ("{0:d9}" -f (Get-Random -Minimum 0 -Maximum 999999999))
$passwd = "Aa" + (Get-Random -Minimum 10000000 -Maximum 99999999)

Step "提交访客登记"
$form = @{
    authorizedQrcodeId  = $(if ($hidden.ContainsKey("authorizedQrcodeId")) { $hidden["authorizedQrcodeId"] } else { "-1" })
    authorizedAccountId = "radius_share"
    accountName         = $name
    idCardNum           = $idcard
    linkAddress         = "某某市某某区某某路1号"
    accountMobile       = $mobile
    accountPwd          = $passwd
}
$pairs = @()
foreach ($k in $form.Keys) { $pairs += ([uri]::EscapeDataString($k) + "=" + [uri]::EscapeDataString([string]$form[$k])) }
$body = $pairs -join "&"

if ($DryRun) {
    Warn "DryRun: 已解析完成，未提交登记"
    Log "portal" $origin
    Log "query" $query
    Log "mobile" $mobile
    foreach ($k in ($hidden.Keys | Sort-Object)) { Log ("hidden." + $k) $hidden[$k] }
    exit 0
}

$reg = New-Req ($origin + "/api/visitor-input.do") "POST" $body "application/x-www-form-urlencoded"
if ($reg.Body -notmatch '"errcode"\s*:\s*"0"') {
    Warn ("登记未成功: " + $reg.Body.Substring(0, [Math]::Min(200, $reg.Body.Length)))
    exit 1
}
$m = [regex]::Match($reg.Body, '"accountMobile"\s*:\s*\"([^\\"]+)\"')
$p = [regex]::Match($reg.Body, '"accountPwd"\s*:\s*\"([^\\"]+)\"')
if ($m.Success) { $mobile = $m.Groups[1].Value }
if ($p.Success) { $passwd = $p.Groups[1].Value }
Ok ("账号 " + $mobile + " / 密码 " + $passwd)

Step "提交认证"
$auth = @{}
foreach ($k in $hidden.Keys) { $auth[$k] = $hidden[$k] }
$auth["userId"] = $mobile
$auth["passwd"] = $passwd
$auth["act"] = "LOGIN"
$auth["urlParameter"] = $query
if (-not $auth.ContainsKey("hostIp")) { $auth["hostIp"] = $origin + "/" }
$pairs = @()
foreach ($k in $auth.Keys) { $pairs += ([uri]::EscapeDataString($k) + "=" + [uri]::EscapeDataString([string]$auth[$k])) }
$r = New-Req ($origin + "/webauth.do?" + $query) "POST" ($pairs -join "&") "application/x-www-form-urlencoded"

if ($r.Body -match "认证成功" -or $r.Body -match "已在线") {
    Ok "认证成功"
} else {
    Warn "认证返回异常，页面片段:"
    Write-Host ($r.Body.Substring(0, [Math]::Min(300, $r.Body.Length)))
}

Step "验证出口"
$ok = $false
foreach ($probe in @("http://connect.rom.miui.com/generate_204","http://www.gstatic.com/generate_204")) {
    try { $v = New-Req $probe "GET" $null $null } catch { continue }
    if ($v.Code -eq 204) { $ok = $true; break }
}
if ($ok) { Ok "出口已连通 (204)" } else { Warn "仍未连通，可能网关处理有延迟，稍等重试" }

Write-Host ""
Write-Host ("账号: " + $mobile) -ForegroundColor Cyan
Write-Host ("密码: " + $passwd) -ForegroundColor Cyan
Write-Host "（记下来，下次掉线可用这两个直接认证）" -ForegroundColor DarkGray
