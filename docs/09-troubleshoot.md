# 09 · 排错树：卡住的时候按这个顺序查

这份文档只解决一件事：**脚本跑不通，到底卡在哪一步。**

先记住一句话：**每一步都有一个可以单独验证的命令。** 不要一路跑到黑，跑一步验一步。

---

## 第 0 步：先确认"我到底在墙里还是墙外"

    node tools/auth-status.js

| 看到 | 含义 | 下一步 |
|---|---|---|
| `已放行（204）` | 出口是通的，认证不是问题 | 如果你还是打不开网页，是 DNS 或代理的问题，跟 portal 无关 |
| `被拦截（302）` | 在墙里，portal 正常工作 | 继续第 1 步 |
| `无法判断` | 连生成 204 的请求都没发出去 | 网卡没连上，或者源地址绑错了 |

---

## 第 1 步：找不到无线网卡

**症状**

    [-] 没找到可用网卡（检查 WiFi 是否已连接）

**先看这条**

    ipconfig

要有 `IPv4 地址 . . . . . . . . . . . . : 172.x.x.x` 这种。只有 `169.254.x.x` 说明 DHCP 没拿到地址。

**要么指定，要么修**

    node oneclick/portal-bypass.js --local 172.18.233.22

- 拿到的是 `169.254.x.x` → 断开重连 WiFi，或 `ipconfig /release` + `ipconfig /renew`
- 完全看不到 WLAN 适配器 → 驱动或飞行模式问题，跟本项目无关

---

## 第 2 步：一直说"已经可以上网"

**症状**

    [+] 当前已经可以上网，无需认证

但你浏览器明明打不开网页。

**原因排序**

1. **机器上还有别的出口（最常见）**。插着网线、手机 USB 共享、装了 Clash/V2Ray 的系统代理、虚拟机网卡。
   - 验证：`route print` 看 `0.0.0.0` 有几条默认路由，分别指向哪个接口
   - 解决：要么给脚本加 `--local <WiFi 的 IP>` 强制绑定，要么临时禁用另一个网卡（`Disable-NetAdapter`）
2. **学校已经把你的 MAC 放进免认证名单**。这不是错误，是好事。
   - 验证：换台设备连同一个 WiFi，如果它跳认证页而你不跳，就是免认证生效了
3. **代理软件劫持了 HTTP**。Clash 的 TUN 模式会把 generate_204 变成自己的响应。
   - 解决：退出代理再试

**强制重认**

    node oneclick/portal-bypass.js --force

---

## 第 3 步：抓不到认证跳转地址

**症状**

    [-] 没有抓到认证跳转地址，用 --portal 手动指定

**手动抓**

浏览器打开 `http://connect.rom.miui.com/generate_204`，看地址栏跳到哪，把完整 URL（含 `?wlanacip=...` 那一串）复制出来：

    node oneclick/portal-bypass.js --portal "http://1.2.3.4:8888/webauth.do?wlanacip=...&vlan=..."

**注意**：地址里的 `wlanuserip` 必须是**你现在的 IP**。IP 变了 URL 就失效，重新抓一次。

---

## 第 4 步：认证页抓到了，但解析不出字段

**症状**

    [-] 只解析到 0 个表单字段，这家 portal 不是这一套

**先看看回来的到底是什么**

    node oneclick/portal-bypass.js --dry-run --portal "<那个 URL>"

如果打印出来是 JSON、是一张图、或者是一段 JavaScript，说明这家不是标准的表单式 portal：

| 返回内容 | 说明 |
|---|---|
| 一坨 JSON | 是 API 式 portal，需要照它的接口另写 |
| `<html>` 但里面是 iframe | 真正的表单在 iframe 里，得抓 iframe 的 URL |
| 403 / 405 | 参数不对或缺少 Referer |
| 空 | 这个 IP 已经被放行了，portal 不再返回表单 |

把自己的现场信息按 [portal 适配模板](../.github/ISSUE_TEMPLATE/portal_info.md) 提交，是这类问题最快的解法。

---

## 第 5 步：访客登记失败

**症状**

    [!] 登记失败: {"errcode":"1","errmsg":"..."}

**按 errmsg 对号**

| errmsg 关键词 | 含义 | 办法 |
|---|---|---|
| 已存在 / 已被使用 | 手机号或身份证撞了 | 脚本会自动换号重试 3 次；还不行就手动 `--mobile <另一个号>` |
| 审核 | 学校真的开了审核 | 这条路死了，看 [02-dead-ends.md](02-dead-ends.md) |
| 验证码 | 登记页加了验证码 | 前端有就说明后端可能强制，先在浏览器里试一次确认 |
| 数据库 / SQL / Exception | 服务端报错 | 字段格式不对，检查身份证校验位、手机号位数 |

**手动确认这个接口还开着**（只读，不写入）

浏览器直接开：`<portal 地址>/api/visitor-input/-1.do`

能看到"访客登记"表单页 = 还开着；404/500 = 被关了。

---

## 第 6 步：认证成功，但出口还不通

**症状**

    [+] 认证成功
    [!] 仍未连通

**按顺序排查**

1. **等 5 秒再试**。BRAS 下发放行规则有延迟，尤其是认证高峰期。
2. `node tools/auth-status.js` 再看一次。
3. **是不是"已在线"**。同一 IP 用第二个账号认证会回"此 IP 已在线"，此时认证其实成功了，出口也通。
4. **DNS 挂了**。认证通了但域名解析不了，表现就是"打不开网页"：
   - `nslookup www.baidu.com`
   - 挂掉就手动指公共 DNS
5. **代理软件还在**。TUN 模式抢了流量，退出再试。
6. **学校按账号限速/限终端数**。换个网站试试，如果全站都慢就是限速。

---

## 第 7 步：中文全是乱码（Windows）

**症状**：cmd 里输出 `Portal 一键认�?`

**原因**：控制台代码页不是 UTF-8。

**解决**

    chcp 65001

`connect.bat` 里已经带了这一句。如果你是自己直接跑 `.ps1`，先 `chcp 65001` 再跑。

---

## 第 8 步：PowerShell 被组策略锁死

**症状**

    无法加载文件 ... 因为在此系统上禁止运行脚本

或

    不能对 Null 值表达式调用方法（ConstrainedLanguage）

**解决**：用 Node 版，绕开 PowerShell 执行策略：

    node oneclick/portal-bypass.js

Node 版只依赖标准库，不需要装任何东西。

---

## 附：一张图记住整个流程

    认证状态? ── 已放行 ──> 不是 portal 问题，查 DNS/代理
        │
        └ 被拦截
             │
        找到网卡? ── 找不到 ──> --local 指定 IP
             │
        抓到跳转? ── 抓不到 ──> --portal 手动贴 URL
             │
        解析出字段? ── 解析不出 ──> 不是这套 portal，提 issue
             │
        登记成功? ── 失败 ──> 看 errmsg，可能审核开了
             │
        认证成功? ── 异常 ──> 密码是否明文？账号是否存在？
             │
        出口连通? ── 不通 ──> 等待 / DNS / 代理 / 限速
             │
           完成

---

## 还查不出来

把这三个东西一起发出来（先脱敏）：

1. `node tools/auth-status.js --json` 的输出
2. `node oneclick/portal-bypass.js --log run.log` 生成的 `run.log`，先跑一遍 `node tools/redact.js run.log`
3. 认证页的 `Server` 响应头

按 [Bug 模板](../.github/ISSUE_TEMPLATE/bug_report.md) 提交。
