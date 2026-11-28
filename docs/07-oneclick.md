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

## 已知边界

- **只对"访客登记免审核"这一种缺陷有效**。如果学校审核是真的，这条路直接死。
- 认证成功后走的是 MAC 绑定，换机器/换网卡要重来。
- 脚本不碰注册表、不装驱动、不改网卡配置，只发 HTTP 请求。
- 会留下一条访客登记记录，见 [05-代价与收尾](05-代价与收尾.md)。

## 自检脚本（给运维的）

`tools/portal-doctor.ps1`，只读，不上传文件：

    powershell -ExecutionPolicy Bypass -File tools/portal-doctor.ps1 -PortalUrl "http://<portal>:8888/webauth.do?<params>"

输出按 P0/P1 排序的问题清单，退出码 = P0 数量，可直接接进 CI。
