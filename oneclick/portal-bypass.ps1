param(
    [string]$PortalUrl = "",
    [string]$LocalIp = "",
    [string]$Mobile = "",
    [string]$Password = "",
    [string]$SaveTo = "",
    [string]$LogFile = "",
    [string]$FallbackPortal = "",
    [int]$Timeout = 15,
    [switch]$Force,
    [switch]$DryRun,
    [switch]$NoSave
)
$ErrorActionPreference = "Stop"
try { [Console]::OutputEncoding = [System.Text.Encoding]::UTF8 } catch {}
try { [System.Net.ServicePointManager]::ServerCertificateValidationCallback = { $true } } catch {}
try { [System.Net.ServicePointManager]::SecurityProtocol = [System.Net.SecurityProtocolType]::Tls12 } catch {}

function Step($m){ Write-Host ("[*] " + $m); Note $m }
function Ok($m){ Write-Host ("[+] " + $m) -ForegroundColor Green; Note $m }
function Warn($m){ Write-Host ("[!] " + $m) -ForegroundColor Yellow; Note $m }
function Fail($m){ Write-Host ("[-] " + $m) -ForegroundColor Red; Note $m }
function Note($m){ if ($script:logFile) { try { Add-Content -Path $script:logFile -Value ((Get-Date).ToString("HH:mm:ss") + " " + $m) -Encoding UTF8 } catch {} } }

$script:logFile = $LogFile
$UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"
$script:cookies = New-Object System.Net.CookieContainer
$script:localIpObj = $null

function Find-Wlan {
    $cands = @()
    try {
        foreach ($a in (Get-CimInstance Win32_NetworkAdapterConfiguration -Filter "IPEnabled=TRUE" -ErrorAction Stop)) {
            $v4 = @($a.IPAddress | Where-Object { $_ -match '^\d+\.\d+\.\d+\.\d+$' })
            if ($v4.Count -eq 0) { continue }
            $na = Get-CimInstance Win32_NetworkAdapter -Filter ("Index=" + $a.InterfaceIndex) -ErrorAction SilentlyContinue
            $name = ""
            if ($na) { $name = "" + $na.NetConnectionID + " " + $na.Name }
            $score = 0
            if ($name -match 'WLAN|Wi-?Fi|Wireless|无线') { $score += 10 }
            if ($v4[0] -like '169.254.*') { $score -= 20 }
            if ($a.DefaultIPGateway -and $a.DefaultIPGateway.Count -gt 0) { $score += 2 }
            $cands += [pscustomobject]@{ Ip=$v4[0]; Mac=$a.MACAddress; Name=$name.Trim(); Score=$score }
        }
    } catch { }
    if ($cands.Count -eq 0) {
        $cur = $null; $list = @()
        foreach ($l in @(& ipconfig /all 2>$null)) {
            if ($l -match '^\S.*adapter\s+(.+):\s*$') {
                $cur = [pscustomobject]@{ Name = $matches[1].Trim(); Ip = ''; Mac = ''; Gw = $false }
                $list += $cur; continue
            }
            if (-not $cur) { continue }
            if ($l -match 'Physical Address[^:]*:\s*([0-9A-Fa-f-]{17})') { $cur.Mac = $matches[1] }
            elseif ($l -match 'IPv4[^:]*:\s*(\d+\.\d+\.\d+\.\d+)') { if (-not $cur.Ip) { $cur.Ip = $matches[1] } }
            elseif ($l -match 'Default Gateway[^:]*:\s*\d+\.\d+\.\d+\.\d+') { $cur.Gw = $true }
        }
        foreach ($x in @($list | Where-Object { $_.Ip -and $_.Mac })) {
            $score = 0
            if ($x.Name -match 'WLAN|Wi-?Fi|Wireless|无线') { $score += 10 }
            if ($x.Ip -like '169.254.*') { $score -= 20 }
            if ($x.Gw) { $score += 2 }
            $cands += [pscustomobject]@{ Ip=$x.Ip; Mac=($x.Mac -replace '-', ':'); Name=$x.Name; Score=$score }
        }
    }
    if ($cands.Count -eq 0) { return $null }
    return ($cands | Sort-Object Score -Descending | Select-Object -First 1)
}

function Req($url,$method,$body,$ctype) {
    $req = [System.Net.HttpWebRequest]::Create($url)
    $req.Method = $method
    $req.UserAgent = $UA
    $req.CookieContainer = $script:cookies
    $req.AllowAutoRedirect = $false
    $req.Timeout = $script:timeout * 1000
    $req.ReadWriteTimeout = $script:timeout * 1000
    $req.Proxy = $null
    $req.KeepAlive = $false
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

function Discover-Portal {
    # 第一优先：不走 DNS，直接用 IP 打网关/门户，DNS 被墙时也不会卡死
    $ipProbes = @()
    $gw = ''
    try { $gw = (Get-NetIPConfiguration -ErrorAction SilentlyContinue | Where-Object { $_.IPv4DefaultGateway } | Select-Object -First 1).IPv4DefaultGateway.NextHop } catch {}
    if (-not $gw -and $script:gwGuess) { $gw = $script:gwGuess }
    $ipProbes += 'http://172.18.1.40/'
    if ($gw) { $ipProbes += ('http://' + $gw + '/') }
    $ipProbes += 'http://172.18.255.253/'
    $script:timeoutSaved = $script:timeout
    if ($script:timeout -gt 5) { $script:timeout = 5 }
    foreach ($p in $ipProbes) {
        try { $r = Req $p "GET" $null $null } catch { continue }
        Note ("ip-probe " + $p + " -> " + $r.Code + " " + $r.Location)
        if ($r.Code -eq 204) { return [pscustomobject]@{ Already=$true; Url=$null } }
        if ($r.Location -and $r.Location -match 'webauth\.do') { return [pscustomobject]@{ Already=$false; Url=[System.Uri]::new([Uri]$p, $r.Location).AbsoluteUri } }
        if ($r.Body -match 'webauth\.do') {
            $m = [regex]::Match($r.Body, '(https?://[^"'']*webauth\.do\?[^"'']*)')
            if ($m.Success) { return [pscustomobject]@{ Already=$false; Url=$m.Groups[1].Value } }
        }
        if ($r.Code -eq 200 -and $r.Body.Length -lt 400 -and $r.Body -notmatch 'webauth') { return [pscustomobject]@{ Already=$true; Url=$null } }
    }
    if ($script:timeoutSaved) { $script:timeout = $script:timeoutSaved }
    # 第二优先：常规 204 探针（依赖 DNS，DNS 挂掉会慢，放后面）
    $probes = @(
        "http://connect.rom.miui.com/generate_204",
        "http://www.gstatic.com/generate_204",
        "http://captive.apple.com/hotspot-detect.html"
    )
    foreach ($p in $probes) {
        try { $r = Req $p "GET" $null $null } catch { continue }
        Note ("probe " + $p + " -> " + $r.Code + " " + $r.Location)
        if ($r.Code -eq 204) { return [pscustomobject]@{ Already=$true; Url=$null } }
        if ($r.Code -eq 200 -and $r.Body.Length -lt 400 -and $r.Body -notmatch 'webauth') {
            return [pscustomobject]@{ Already=$true; Url=$null }
        }
        if ($r.Location) { return [pscustomobject]@{ Already=$false; Url=$r.Location } }
        if ($r.Body -match 'webauth\.do') {
            $m = [regex]::Match($r.Body, '(https?://[^"'']*webauth\.do\?[^"'']*)')
            if ($m.Success) { return [pscustomobject]@{ Already=$false; Url=$m.Groups[1].Value } }
        }
    }
    return [pscustomobject]@{ Already=$null; Url=$null }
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
    $prefixes = @("110101","310101","440101","441203","320102","510104","420102","370202","500103","610102")
    $prefix = Get-Random -InputObject $prefixes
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
    $surnames = @(0x5F20,0x738B,0x674E,0x8D75,0x5218,0x9648,0x6768,0x9EC4,0x5468,0x5434)
    $givens = @(0x4F1F,0x5F3A,0x78CA,0x5A1C,0x6D0B,0x654F,0x96EA,0x742A,0x6D9B,0x7433)
    $s = [char](Get-Random -InputObject $surnames)
    $g = [char](Get-Random -InputObject $givens)
    return ("" + $s + $g)
}

function New-Mobile {
    return ("1" + (Get-Random -Minimum 3 -Maximum 9) + ("{0:d9}" -f (Get-Random -Minimum 0 -Maximum 999999999)))
}

function UrlEncode($h) {
    $pairs = @()
    foreach ($k in $h.Keys) { $pairs += ([uri]::EscapeDataString($k) + "=" + [uri]::EscapeDataString([string]$h[$k])) }
    return ($pairs -join "&")
}

# ---------------- main ----------------
Write-Host ""
Write-Host "  Portal 一键认证助手 v2" -ForegroundColor Cyan
Write-Host "  -----------------------" -ForegroundColor DarkGray
$script:timeout = $Timeout

if ($PSVersionTable.PSVersion.Major -lt 5) { Fail "需要 PowerShell 5.1 或更高"; exit 1 }

$LocalIp = $LocalIp.Trim()
if (-not $LocalIp) {
    Step "识别无线网卡"
    $info = Find-Wlan
    if (-not $info) { Fail "没找到可用网卡（检查 WiFi 是否已连接）"; exit 1 }
    Ok ("网卡: " + $info.Name)
    Ok ("地址: " + $info.Ip + "   MAC: " + $info.Mac)
    $LocalIp = $info.Ip
    $script:mac = $info.Mac
} else {
    Step ("使用指定地址 " + $LocalIp)
}
$script:localIpObj = [System.Net.IPAddress]::Parse($LocalIp)

if (-not $PortalUrl) {
    Step "探测是否已联网"
    $d = Discover-Portal
    if ($d.Already -eq $true -and -not $Force) {
        Ok "当前已经可以上网，无需认证（要强制重认加 -Force）"
        exit 0
    }
    if ($d.Already -eq $null) { Warn "三个探测地址都没给出明确结果，尝试用 302 地址继续" }
    $PortalUrl = $d.Url
    if (-not $PortalUrl -and $FallbackPortal) {
        if (-not $script:mac) { $script:mac = Get-MacForIp $LocalIp }
        $sep = '?'
        if ($FallbackPortal -match '\?') { $sep = '&' }
        $PortalUrl = $FallbackPortal + $sep + 'wlanuserip=' + [uri]::EscapeDataString($LocalIp) + '&mac=' + [uri]::EscapeDataString([string]$script:mac)
        Warn ("探测失败，改用本校预设门户地址补全: " + $PortalUrl)
    }
    if (-not $PortalUrl) { Fail "没抓到认证跳转地址（可以手动指定 -PortalUrl）"; exit 1 }
}
Ok ("认证地址: " + $PortalUrl)

$u = [System.Uri]$PortalUrl
$origin = $u.GetLeftPart([System.UriPartial]::Authority)
$query = $u.Query.TrimStart('?')

Step "抓取认证页"
$page = Req ($origin + "/webauth.do?" + $query) "GET" $null $null
if ($page.Code -ne 200) { Fail ("认证页返回 " + $page.Code); exit 1 }
$hidden = Parse-Hidden $page.Body
if ($hidden.Count -lt 3) { Fail "认证页里没解析到表单字段，这家 portal 不是这一套（见 docs/02-dead-ends.md）"; exit 1 }
Ok ("隐藏字段 " + $hidden.Count + " 个")

$isLoginOnly = ($Mobile -and $Password)
if ($isLoginOnly) {
    Step ("使用已有账号 " + $Mobile)
} else {
    $name   = Random-Name
    $idcard = Make-IdCard
    $passwd = "Aa" + (Get-Random -Minimum 10000000 -Maximum 99999999)
    $mobile = if ($Mobile) { $Mobile } else { New-Mobile }

    $ok = $false
    for ($try = 1; $try -le 3; $try++) {
        Step ("提交访客登记（第 " + $try + " 次）")
        $form = @{
            authorizedQrcodeId  = $(if ($hidden.ContainsKey("authorizedQrcodeId")) { $hidden["authorizedQrcodeId"] } else { "-1" })
            authorizedAccountId = "radius_share"
            accountName         = $name
            idCardNum           = $idcard
            linkAddress         = "某某市某某区某某路1号"
            accountMobile       = $mobile
            accountPwd          = $passwd
        }
        if ($DryRun) {
            Warn "DryRun: 解析完成，未提交"
            Write-Host ("  portal  : " + $origin)
            Write-Host ("  query   : " + $query)
            Write-Host ("  拟用账号: " + $mobile)
            foreach ($k in ($hidden.Keys | Sort-Object)) { Write-Host ("  " + $k + " = " + $hidden[$k]) }
            exit 0
        }
        $reg = Req ($origin + "/api/visitor-input.do") "POST" (UrlEncode $form) "application/x-www-form-urlencoded"
        Note ("register -> " + $reg.Code + " " + $reg.Body.Substring(0, [Math]::Min(160, $reg.Body.Length)))
        if ($reg.Body -match '"errcode"\s*:\s*"0"') {
            $m2 = [regex]::Match($reg.Body, '"accountMobile"\s*:\s*\\"([^\\"]+)\\"')
            $p2 = [regex]::Match($reg.Body, '"accountPwd"\s*:\s*\\"([^\\"]+)\\"')
            if ($m2.Success) { $mobile = $m2.Groups[1].Value }
            if ($p2.Success) { $passwd = $p2.Groups[1].Value }
            $ok = $true
            break
        }
        if ($reg.Body -match "已存在|重复|已被使用") { $mobile = New-Mobile; continue }
        Warn ("登记失败: " + $reg.Body.Substring(0, [Math]::Min(160, $reg.Body.Length)))
        Start-Sleep -Seconds 2
    }
    if (-not $ok) { Fail "访客登记三次都没成功，停下（可能是审核开了，见 docs/03-breakthrough.md）"; exit 1 }
    Ok ("账号 " + $mobile + " / 密码 " + $passwd)
}

Step "提交认证"
$auth = @{}
foreach ($k in $hidden.Keys) { $auth[$k] = $hidden[$k] }
$auth["userId"] = $mobile
$auth["passwd"] = $(if ($Password) { $Password } else { $passwd })
$auth["act"] = "LOGIN"
$auth["urlParameter"] = $query
if (-not $auth.ContainsKey("hostIp") -or -not $auth["hostIp"]) { $auth["hostIp"] = $origin + "/" }
$r = Req ($origin + "/webauth.do?" + $query) "POST" (UrlEncode $auth) "application/x-www-form-urlencoded"
Note ("auth -> " + $r.Code)

$success = ($r.Body -match "认证成功" -or $r.Body -match "已在线" -or $r.Body -match "loginSuccess")
if ($success) { Ok "认证成功" } else {
    Warn "认证返回异常，页面片段:"
    Write-Host ($r.Body.Substring(0, [Math]::Min(300, $r.Body.Length)))
}

Step "验证出口"
$online = $false
foreach ($probe in @("http://connect.rom.miui.com/generate_204","http://www.gstatic.com/generate_204")) {
    try { $v = Req $probe "GET" $null $null } catch { continue }
    if ($v.Code -eq 204) { $online = $true; break }
}
if ($online) { Ok "出口已连通 (204)" } else { Warn "仍未连通：网关可能有延迟，稍后重试或看 -LogFile" }

$finalMobile = $mobile
$finalPass = $(if ($Password) { $Password } else { $passwd })
Write-Host ""
Write-Host ("账号: " + $finalMobile) -ForegroundColor Cyan
Write-Host ("密码: " + $finalPass) -ForegroundColor Cyan
Write-Host "（记下来，下次掉线可直接 -Mobile <号> -Password <密码> 复用）" -ForegroundColor DarkGray

$savePath = $SaveTo
if ($NoSave) { $savePath = $null }
if (-not $savePath -and -not $isLoginOnly) { $savePath = Join-Path (Split-Path -Parent $MyInvocation.MyCommand.Path) "visitor-accounts.txt" }
if ($savePath -and -not $isLoginOnly) {
    try {
        $line = ((Get-Date).ToString("yyyy-MM-dd HH:mm:ss") + "  " + $finalMobile + "  " + $finalPass + "  " + $LocalIp + "  " + $(if ($online) { "OK" } else { "FAIL" }))
        Add-Content -Path $savePath -Value $line -Encoding UTF8
        Write-Host ("已追加到: " + $savePath) -ForegroundColor DarkGray
    } catch { Warn ("写文件失败: " + $_.Exception.Message) }
}
if (-not $success -or -not $online) { exit 1 }
exit 0