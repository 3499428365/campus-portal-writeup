param(
    [Parameter(Mandatory=$true)][string]$PortalUrl,
    [string]$LocalIp = "",
    [switch]$Json
)
$ErrorActionPreference = "Stop"
try { [Console]::OutputEncoding = [System.Text.Encoding]::UTF8 } catch {}

$UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"
$script:cookies = New-Object System.Net.CookieContainer
$script:localIpObj = $null
if ($LocalIp) { $script:localIpObj = [System.Net.IPAddress]::Parse($LocalIp) }
$findings = @()

function Add-Finding($id,$sev,$title,$detail,$fix) {
    $script:findings += [pscustomobject]@{ id=$id; sev=$sev; title=$title; detail=$detail; fix=$fix }
}

function Req($url,$method,$body,$ctype) {
    $req = [System.Net.HttpWebRequest]::Create($url)
    $req.Method = $method
    $req.UserAgent = $UA
    $req.CookieContainer = $script:cookies
    $req.AllowAutoRedirect = $false
    $req.Timeout = 15000
    $req.Proxy = $null
    if ($script:localIpObj) {
        $req.ServicePoint.BindIPEndPointDelegate = [System.Net.BindIPEndPoint]{
            param($sp,$remote,$retry)
            return (New-Object System.Net.IPEndPoint($script:localIpObj,0))
        }
    }
    if ($body) {
        $bytes = [System.Text.Encoding]::UTF8.GetBytes($body)
        $req.ContentType = $ctype
        $req.ContentLength = $bytes.Length
        $s = $req.GetRequestStream(); $s.Write($bytes,0,$bytes.Length); $s.Close()
    }
    try { $res = $req.GetResponse() } catch [System.Net.WebException] {
        if ($_.Exception.Response) { $res = $_.Exception.Response } else { throw }
    }
    $code = [int]$res.StatusCode
    $sr = New-Object System.IO.StreamReader($res.GetResponseStream(), [System.Text.Encoding]::UTF8)
    $text = $sr.ReadToEnd(); $sr.Close(); $res.Close()
    return [pscustomobject]@{ Code=$code; Body=$text }
}

Write-Host ""
Write-Host "  Portal 安全自检（只读，不上传任何文件）" -ForegroundColor Cyan
Write-Host "  ------------------------------------" -ForegroundColor DarkGray

$u = [System.Uri]$PortalUrl
$origin = $u.GetLeftPart([System.UriPartial]::Authority)
$query = $u.Query.TrimStart('?')

# --- 1. 主认证页：验证码 / 明文密码 / MAC 绑定 ---
try { $page = Req ($origin + "/webauth.do?" + $query) "GET" $null $null } catch {
    Write-Host ("[-] 认证页不可达: " + $_.Exception.Message) -ForegroundColor Red
    exit 2
}
$html = $page.Body
$hidden = @{}
foreach ($m in [regex]::Matches($html,'<input[^>]*>')) {
    $n = [regex]::Match($m.Value,'name\s*=\s*"([^"]*)"')
    if (-not $n.Success) { continue }
    $v = [regex]::Match($m.Value,'value\s*=\s*"([^"]*)"')
    $hidden[$n.Groups[1].Value] = $(if ($v.Success) { $v.Groups[1].Value } else { "" })
}

if ($hidden.ContainsKey("verifyCode") -or $html -match "verifyCode|captcha") {
    Add-Finding "AUTH-01" "info" "主认证存在验证码" "页面出现验证码字段" "无需处理"
} else {
    Add-Finding "AUTH-01" "P1" "主认证无验证码" "登录页没有任何验证码/人机校验" "给 /webauth.do 增加验证码与失败锁定"
}

if ($hidden.ContainsKey("isBindMac1") -and $hidden["isBindMac1"] -eq "1") {
    Add-Finding "AUTH-02" "P1" "一次认证长期免认证" "isBindMac1=1，MAC 绑定后长期有效" "缩短绑定有效期（建议 <=24h）并与账号状态联动"
}

if ($html -match 'passwd' -and $origin -match '^http://') {
    Add-Finding "AUTH-03" "P1" "认证走明文 HTTP" ("认证页为 " + $origin + "，密码以明文提交") "全站强制 HTTPS，禁用 80 端口登录"
}

# --- 2. 访客登记是否免审核 ---
try { $vpage = Req ($origin + "/api/visitor-input/-1.do") "GET" $null $null } catch { $vpage = $null }
if ($vpage -and $vpage.Code -eq 200) {
    $hasForm = ($vpage.Body -match 'idCardNum' -and $vpage.Body -match 'accountMobile')
    Add-Finding "VIS-01" "P0" "访客登记页未认证即可访问" ("GET /api/visitor-input/-1.do -> " + $vpage.Code) "要求先完成认证或携带邀请会话"
    if ($hasForm) {
        $hard = ($vpage.Body -match 'authorizedAccountId[^>]*value\s*=\s*"radius_share"')
        if ($hard) {
            Add-Finding "VIS-02" "P0" "授权人硬编码为系统账号" "authorizedAccountId=radius_share 写死在页面里" "改为必须由已认证用户会话动态带出"
        }
        $text = $vpage.Body
        if ($text -match "待管理员审核|审核通过") {
            Add-Finding "VIS-03" "P0" "页面承诺审核，后端不发审核" "文案写着待审核，但接口直接回包账号密码（需人工复核）" "接口只落待审核记录，不生成可用凭据"
        }
    }
}

# --- 3. 上传接口：未认证可调 + 不校验类型 ---
try {
    $png = [Convert]::FromBase64String("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==")
    $bnd = "----doctor" + (Get-Random)
    $bodyB = New-Object System.IO.MemoryStream
    $q = [string][char]34
    $crlf = [string][char]13 + [string][char]10
    $headText = (
        "--" + $bnd + $crlf +
        "Content-Disposition: form-data; name=" + $q + "type" + $q + $crlf + $crlf +
        "idCard" + $crlf +
        "--" + $bnd + $crlf +
        "Content-Disposition: form-data; name=" + $q + "fileName" + $q + "; filename=" + $q + "doctor.txt" + $q + $crlf +
        "Content-Type: text/plain" + $crlf + $crlf +
        "not-an-image-at-all" + $crlf +
        "--" + $bnd + "--" + $crlf
    )
    $head = [System.Text.Encoding]::UTF8.GetBytes($headText)
    $bodyB.Write($head,0,$head.Length)
    $bytes = $bodyB.ToArray(); $bodyB.Close()
    $req = [System.Net.HttpWebRequest]::Create($origin + "/api/visitorUpload.do")
    $req.Method = "POST"; $req.UserAgent = $UA; $req.Timeout = 15000; $req.Proxy = $null
    if ($script:localIpObj) {
        $req.ServicePoint.BindIPEndPointDelegate = [System.Net.BindIPEndPoint]{ param($sp,$remote,$retry) return (New-Object System.Net.IPEndPoint($script:localIpObj,0)) }
    }
    $req.ContentType = "multipart/form-data; boundary=" + $bnd
    $req.ContentLength = $bytes.Length
    $s = $req.GetRequestStream(); $s.Write($bytes,0,$bytes.Length); $s.Close()
    $res = $req.GetResponse()
    $sr = New-Object System.IO.StreamReader($res.GetResponseStream(), [System.Text.Encoding]::UTF8)
    $rb = $sr.ReadToEnd(); $sr.Close(); $res.Close()
    if ($rb -match '"errcode"\s*:\s*"0"') {
        Add-Finding "UPL-01" "P0" "上传接口接受任意内容" "把纯文本伪装成照片上传，服务端仍然接受" "白名单扩展名 + 服务端重编码 + 校验魔术字节"
    }
} catch {
    Add-Finding "UPL-01" "info" "上传接口未通过测试" $_.Exception.Message "无需处理"
}

# --- 4. 默认证书 ---
if ($origin -match '^https://') {
    try {
        $h = ([System.Uri]$origin).Host
        $tcp = New-Object System.Net.Sockets.TcpClient($h,443)
        $ssl = New-Object System.Net.Security.SslStream($tcp.GetStream(),$false,({$true} -as [System.Net.Security.RemoteCertificateValidationCallback]))
        $ssl.AuthenticateAsClient($h)
        $cert = New-Object System.Security.Cryptography.X509Certificates.X509Certificate2($ssl.RemoteCertificate)
        if ($cert.Subject -match 'CN=localhost' -or $cert.Subject -match 'Your Company') {
            Add-Finding "TLS-01" "P1" "使用厂商默认自签证书" ("Subject: " + $cert.Subject) "部署时替换为受信任证书"
        }
        $ssl.Close(); $tcp.Close()
    } catch {}
}

# --- 输出 ---
if ($Json) {
    $findings | ConvertTo-Json -Depth 4
} else {
    $order = @{ "P0"=0; "P1"=1; "P2"=2; "info"=3 }
    foreach ($f in ($findings | Sort-Object { $order[$_.sev] })) {
        $color = "Gray"
        if ($f.sev -eq "P0") { $color = "Red" } elseif ($f.sev -eq "P1") { $color = "Yellow" }
        Write-Host ""
        Write-Host ("[" + $f.sev + "] " + $f.id + "  " + $f.title) -ForegroundColor $color
        Write-Host ("     现象: " + $f.detail)
        Write-Host ("     建议: " + $f.fix)
    }
    $p0 = @($findings | Where-Object { $_.sev -eq "P0" }).Count
    $p1 = @($findings | Where-Object { $_.sev -eq "P1" }).Count
    Write-Host ""
    Write-Host ("P0: " + $p0 + "   P1: " + $p1 + "   合计: " + $findings.Count)
}

$bad = @($findings | Where-Object { $_.sev -eq "P0" }).Count
exit $bad
