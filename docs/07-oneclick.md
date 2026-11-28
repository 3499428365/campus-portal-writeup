# 07 · 一键脚本：让别人双击就能上网

## 交付物

| 文件 | 说明 |
|---|---|
| `oneclick/connect.bat` | 双击运行 |
| `oneclick/portal-bypass.ps1` | 真正干活的部分（PowerShell 5.1，Windows 自带） |

## 它到底做了什么

    connect.bat
      └─ powershell -ExecutionPolicy Bypass -File portal-bypass.ps1
           ├─ 1. 找无线网卡：从 Win32_NetworkAdapterConfiguration 取 IP + MAC
           ├─ 2. 探测：GET generate_204，抓到 302 的 Location
           │       → 认证地址和全部参数都在这个 URL 里，不需要写死
           ├─ 3. 抓认证页，正则抽出所有 <input> 的 name/value（实测 33 个）
           ├─ 4. 提交访客登记：随机姓名 + 合法校验位身份证 + 随机手机 + 强密码
           ├─ 5. 从响应的 errmsg 里解析出账号密码
           ├─ 6. POST /webauth.do?<原参数> 带上全部隐藏字段 + userId/passwd + act=LOGIN
           └─ 7. 再打一次 generate_204，看到 204 就打印结果

## 两个必须做对的技术点

### 1. 请求必须绑定到无线网卡的源地址

如果这台机器同时插着网线（自带流量），系统默认路由走网线，你在脚本里发出的 HTTP 请求**会从网线出去**，永远看不到 302，永远以为"已经能上网了"。

解决办法（PowerShell 5.1 可用）：

    $req.ServicePoint.BindIPEndPointDelegate = [System.Net.BindIPEndPoint]{
        param($sp, $remote, $retry)
        return (New-Object System.Net.IPEndPoint($script:localIpObj, 0))
    }

这一段是整个脚本能不能通用起来的关键。

### 2. 不要写死 portal 地址

各家学校的 portal 地址、参数名都不一样。正确的做法是**让它自己告诉你**：
请求任何一个会触发重定向的地址（`connect.rom.miui.com/generate_204`），
网关会回 302，Location 里带着 `wlanacip`、`wlanacname`、`wlanuserip`、`mac`、`vlan`，
这些就是认证所需的全部上下文。

## 实测输出

    [*] 使用指定地址 172.18.233.22
    [+] 认证地址: http://<portal>/webauth.do?wlanacip=...&vlan=1008
    [*] 抓取认证页
    [+] 隐藏字段 33 个: auth_type, ..., templatetype, urlParameter, userId, ...
    [*] 提交访客登记
    [+] 账号 16763xxxxxx / 密码 Aa66xxxxxx
    [*] 提交认证
    [+] 认证成功
    [*] 验证出口
    [+] 出口已连通 (204)

## 参数（v2）

| 参数 | 作用 |
|---|---|
| `-PortalUrl <url>` | 手动指定认证地址；不填则自动探测 |
| `-LocalIp <ip>` | 手动指定源地址；不填则自动找无线网卡 |
| `-Mobile <号> -Password <密码>` | 复用已有账号，跳过访客登记（掉线重连用这个） |
| `-Force` | 已在线也强制重新认证，用于刷新 MAC 绑定 |
| `-SaveTo <file>` | 账号结果追加到指定文件；默认 `oneclick/visitor-accounts.txt` |
| `-LogFile <file>` | 逐步写日志，排错用 |
| `-Timeout <秒>` | 单次请求超时，默认 15 |
| `-DryRun` | 只探测和解析，不提交任何东西 |

常用组合：

    # 第一次用：全自动
    connect.bat

    # 掉线了，用之前记下的账号重连
    connect.bat -Mobile 13900000000 -Password Aa123456

    # 先看看这家 portal 的字段，不提交
    connect.bat -DryRun

## v2 相比 v1 补了什么

- **能复用账号**：第一次跑完会打印并保存账号密码，之后不用每次造新号（少留一条登记记录）。
- **会重试**：访客登记的手机号被占用会自动换号，最多 3 次。
- **有日志**：`-LogFile` 把每一步的请求结果写下来，别人报 issue 时直接发这个文件。
- **支持 HTTPS portal**：有些学校 portal 是自签证书，脚本已放过证书校验（只针对认证用途，别拿去干别的）。
- **退出码有意义**：0 = 通了，1 = 没通，可以直接写成批处理或计划任务。

## 配套的其他工具

| 工具 | 什么时候用 |
|---|---|
| `tools/net-bench.js` | 认证前后各跑一次，用数字对比。见 [08-bench.md](08-bench.md) |
| `tools/portal-doctor.ps1` | 你是运维，想知道这套系统坏在哪 |

## Node 跨平台版（推荐）

PowerShell 版有两个绕不过去的坑：执行策略可能被组策略锁死；macOS/Linux 没有 PowerShell。所以有了 `oneclick/portal-bypass.js`：

    node oneclick/portal-bypass.js                        # 全自动
    node oneclick/portal-bypass.js --dry-run              # 只看解析，不提交
    node oneclick/portal-bypass.js --mobile 139... --password Aa...   # 复用账号
    node oneclick/portal-bypass.js --force                # 已在线也重认
    node oneclick/portal-bypass.js --log run.log --save accounts.txt

和 PowerShell 版行为一致，只是把参数从 `-Xxx` 换成 `--xxx`，并且**多了一个缓存**：认证成功后会把认证地址写到 `oneclick/portal-cache.txt`，`tools/auth-status.js` 靠它查状态。这个文件已被 .gitignore 忽略（里面是校内地址）。

两个版本怎么选：

| 情况 | 用哪个 |
|---|---|
| Windows，执行策略正常 | 都行，双击 `connect.bat` 最省事 |
| Windows，报"禁止运行脚本" | Node 版 |
| macOS / Linux | Node 版 |
| 要 IDE 里调试 | Node 版（PowerShell 在沙箱里常被降权） |

## 已知边界

- **只对"访客登记免审核"这一种缺陷有效**。如果学校审核是真的，这条路直接死。
- 认证成功后走的是 MAC 绑定，换机器/换网卡要重来。
- 脚本不碰注册表、不装驱动、不改网卡配置，只发 HTTP 请求。
- 会留下一条访客登记记录，见 [05-代价与收尾](05-代价与收尾.md)。

## 自检脚本（给运维的）

`tools/portal-doctor.ps1`，只读，不上传文件：

    powershell -ExecutionPolicy Bypass -File tools/portal-doctor.ps1 -PortalUrl "http://<portal>:8888/webauth.do?<params>"

输出按 P0/P1 排序的问题清单，退出码 = P0 数量，可直接接进 CI。
