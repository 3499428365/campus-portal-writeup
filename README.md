# 广东肇庆航空职业学院 · 校园网认证绕过（实测记录）

> Guangdong Zhaoqing Aviation Vocational College (ZQAVC) · campus WiFi captive-portal bypass
> 关键词：肇庆航院 / 肇庆航空 / ZQAVC / WIFI-5G / bossWeb / 4Q_Bras / 校园网认证

> 本校专属：把这所学校宿舍 WiFi（`WIFI-5G`）的认证体系拆开、跑通、写成能双击用的工具。
> 从"连上 WiFi 但上不了网"，到九条死路，到最后一击，到 `generate_204` 返回 204 的全过程。
>
> **只对广东肇庆航空职业学院这套 `bossWeb` 门户有效**。别的学校是另一套系统，先看 [docs/10-telecom-portal.md](docs/10-telecom-portal.md) 判断。

## 本校速查

| 项 | 值 |
|---|---|
| WiFi | `WIFI-5G`（开放，无加密） |
| 认证门户 | `http://172.18.1.2:8888`（`bossWebV1.0.1`） |
| BRAS | `172.18.1.40`（`axe_bras/1.0`） |
| 认证页常量 | `wlanacip=172.18.1.40` · `wlanacname=4Q_Bras` · `vlan=1008` |
| 一键上网 | 双击 `oneclick/zqavc.bat` |
| 详细校情 | [docs/11-zqavc.md](docs/11-zqavc.md) |

> **⚠️ 本仓库内容由 AI 辅助生成。**
> 文档与脚本是 AI 生成的初稿，再经本机实测校订；实测数据真实，但 AI 撰写的解释、定级、建议可能有错，
> 请以你自己的复核为准。完整条款见 [DISCLAIMER.md](DISCLAIMER.md)。


> **只想用，不想看文档？** 下载一个文件双击就行：[`oneclick/START-HERE.bat`](oneclick/START-HERE.bat)
> （Windows，零安装、只读探测，跑完自动生成报告）
> **给别的学校的朋友**：把这一个文件发过去，双击 → 出 `probe-*.txt` → 他把报告发回来即可。
> 三步走图解放这儿 → [GET-STARTED.md](GET-STARTED.md)
## 不想麻烦？直接下载，双击就完事

不用看文档、不用装任何东西（Windows 自带 PowerShell 5.1 就够）：

| 我要 | 直接下这个文件 | 双击之后 |
|---|---|---|
| **连上网** | [**zqavc.bat**](https://github.com/3499428365/zhaoqing-aviation-college-campus-net/releases/download/v0.5.2/zqavc.bat)（22 KB，单文件自带全部代码） | 自动认证，打印账号密码，看到 `[+] 出口已连通 (204)` 就通了 |
| **看看网络怎么样** | [**net-check.bat**](https://github.com/3499428365/zhaoqing-aviation-college-campus-net/releases/download/v0.5.2/net-check.bat)（约 19 KB，单文件自带全部代码） | 出七节报告：本机信息 / 认证状态 / 延迟 / DNS / 测速 / 出口 / **限速检测** |

下载方式：**点一下链接就直接存进「下载」文件夹**（Release 附件，浏览器不会把脚本当网页打开）。
也可以从 [Releases 页面](https://github.com/3499428365/zhaoqing-aviation-college-campus-net/releases) 手动挑文件。

> 两个文件都是**单文件自解压**（`certutil` 把内嵌脚本解到 `%TEMP%` 再跑，跑完自己删掉），不需要配套文件、不写注册表、不装驱动。
> 认证书包里已经预设本校门户 `172.18.1.2:8888` + `4Q_Bras` + `vlan 1008`，换学校的朋友请走 [GET-STARTED.md](GET-STARTED.md)。

## 一句话结论

校园网的认证体系把"你是谁"这件事，交给了**你自己填的那张表**。
它问你要一个身份，然后在没有任何人复核的情况下，相信了你填的那个身份。

## 直接想用

| 你要什么 | 看这里 |
|---|---|
| **本校宿舍上网（双击）** | [oneclick/zqavc.bat](oneclick/zqavc.bat) — 预设了 `172.18.1.2:8888` + `4Q_Bras` + `vlan 1008` |
| 双击就能上网（通用） | [oneclick/](oneclick/) → `connect.bat`（Windows） |
| 我是路人 / 我要发给朋友试他学校 | [GET-STARTED.md](GET-STARTED.md) → [oneclick/START-HERE.bat](oneclick/START-HERE.bat)（单文件：在线判断 + 厂商识别 + 缺陷自查 + 网速基线，一份报告全出） |
| 没有 PowerShell 或执行策略被锁 | [oneclick/portal-bypass.js](oneclick/portal-bypass.js) → `node oneclick/portal-bypass.js` |
| 我现在到底在线没 | 用 START-HERE.bat（报告第三节）· 或 [tools/auth-status.js](tools/auth-status.js) → `node tools/auth-status.js` |
| 判断自己学校的 portal 是哪一套 / 有哪些缺陷 | 用 START-HERE.bat（报告第四、六节）· 或 [tools/portal-doctor.js](tools/portal-doctor.js)（Node）· [tools/portal-doctor.ps1](tools/portal-doctor.ps1)（Windows） |
| 认证前后对比网速 / 抓基线 | 用 START-HERE.bat（报告第七节）· 详细版 [tools/net-bench.js](tools/net-bench.js) · [docs/08-bench.md](docs/08-bench.md) |
| 卡住了不知道哪一步错 | [docs/09-troubleshoot.md](docs/09-troubleshoot.md) |
| 搞懂原理 | [docs/03-breakthrough.md](docs/03-breakthrough.md) |
| 看别人踩过的坑 | [docs/02-dead-ends.md](docs/02-dead-ends.md) |
| 我们这套跑不通：我的学校不是 bossWeb | [docs/10-telecom-portal.md](docs/10-telecom-portal.md)（六种门户的判读口诀） |

## 我在做什么

| 项 | 内容 |
|---|---|
| 起点 | 宿舍 WLAN 能连上，IP 拿到，ping 不通，浏览器反复跳认证页 |
| 目标 | 不付费、不认证到账，让这台机器正常上网 |
| 手段 | 只有这台笔记本，没有服务器、没有域名、没有 VPS |
| 结果 | 认证成功，`generate_204` 返回 204，全程约 40 分钟 |

## 路线图

| 章节 | 内容 |
|---|---|
| [01-起点](docs/01-start.md) | 怎么判断是 portal 而不是网络坏了 |
| [02-死路清单](docs/02-dead-ends.md) | **九条我试过但不通的路**，含每条为什么死 |
| [03-突破口](docs/03-breakthrough.md) | 访客登记：它为什么能过 |
| [04-完整操作](docs/04-walkthrough.md) | 从抓页面到 204 的每一步命令与输出 |
| [05-代价与收尾](docs/05-cost.md) | 留了什么痕迹、怎么处理 |
| [06-修复建议](docs/06-fixes.md) | 如果你是运维，怎么把这条路堵上 |
| [07-一键脚本](docs/07-oneclick.md) | 脚本怎么写成通用的、踩了哪些坑 |
| [08-网络体检](docs/08-bench.md) | 认证前是什么样、认证后是什么样，用数字说话 |
| [09-排错树](docs/09-troubleshoot.md) | 卡住时的八步排查，每步都有可单独验证的命令 |
| [10-别的门户](docs/10-telecom-portal.md) | 电信「天翼校园网」实地报告解读：为什么这招失效、该改走哪条路 |
| [11-本校档案](docs/11-zqavc.md) | **广东肇庆航空职业学院**的全部常量、实测数据、同学使用步骤 |
| [DISCLAIMER](DISCLAIMER.md) | 用途限制、数据与隐私、无担保（含 AI 生成声明） |

## 工具

| 文件 | 作用 |
|---|---|
| `oneclick/portal-bypass.js` | **一键认证（Node 跨平台，推荐）**：自动探测、自动登记、复用账号、日志、重试、HTTPS |
| `oneclick/portal-bypass.ps1` | 一键认证（Windows 版，v2：`-Mobile/-Password/-Force/-LogFile/-NoSave`） |
| `oneclick/connect.bat` | Windows 双击入口 |
| `oneclick/START-HERE.bat` | **单文件探测（发给他人的那一个）**：在线判断 + 厂商识别 + 缺陷自查 + 接口地图 + 网速基线，跑完落一份 `probe-*.txt` |
| `oneclick/school-probe.ps1` / `.js` | 上面 bat 里的本体，也可单独跑 |
| `tools/auth-status.js` | 查在线状态：本机地址、是否放行、上次用的账号 |
| `tools/portal-doctor.js` | **运维自检（Node）**：9 类缺陷，按 P0/P1/P2 输出，退出码 = P0 数量 |
| `tools/portal-doctor.ps1` | 同上的 Windows 版 |
| `tools/net-bench.js` | 零依赖测速：portal 拦截 / DNS / TCP RTT / 下载（多源）/ IPv6，支持前后对比 |
| `tools/redact.js` | 贴日志前脱敏：IP / MAC / 手机号 / 身份证 / 邮箱 / 账号密码 |
| `poc/auth-check.js` | 最小化验证：认证后是不是真的通了 |
| `poc/visitor-register.js` | 最小化验证：访客登记接口是否真的免审核 |

所有脚本**零依赖**：Node 16+ 只用标准库，PowerShell 5.1 用 Windows 自带。

## 最值钱的一章

**02-死路清单**。因为翻到这里的人会知道：这不是抄了一个教程，是真的把每一条都撞了一遍。

## 贡献

- 你的学校跑不通 → 用 [Bug 模板](.github/ISSUE_TEMPLATE/bug_report.md)
- 你的学校是另一套 portal → 用 [适配模板](.github/ISSUE_TEMPLATE/portal_info.md)
- 贴日志前务必脱敏：校内 IP、MAC、portal 地址、手机号。
- 代码规范与提交方式见 [CONTRIBUTING.md](CONTRIBUTING.md)，改动记录见 [CHANGELOG.md](CHANGELOG.md)。

## 免责与 AI 生成声明

**1. 内容由 AI 辅助生成。** 本仓库的文档正文、脚本代码、修复建议，均为 AI 编程助手生成的初稿，
再由本机实测校订与验证。AI 会犯错：可能把厂商认错、把协议行为解释错、把严重性定得过高或过低。
**请以你自己的复核为准**，不要把这里的结论当权威依据。

**2. 实测数据是真实的。** 所有状态码、响应头、字段名、耗时、测速数字，都来自真实设备，不是编的。

**3. 只用于安全研究与自查。** 未经授权对他人网络使用这些方法可能违法，也可能违反你所在学校/单位的规章。
**别在别人的网络里试**，也别拿它干会被追溯的事。痕迹评估见 [05-代价与收尾](docs/05-cost.md)。

**4. 按现状提供，无担保。** 脚本可能在你机器上失败或误判；运行前请自行阅读源码（纯文本、零依赖、无联网下载）。

**5. 不含真实凭据。** 仓库内无校名、学号、密码、身份证、MAC、内网 IP 明文。

完整条款（用途限制、隐私、无担保、许可边界）→ [DISCLAIMER.md](DISCLAIMER.md)

## License

MIT