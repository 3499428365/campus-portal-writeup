# CHANGELOG

## [0.5.1] - 2026-11-30

### 新增
- `oneclick/net-check.bat`：单文件自解压网络体检（本机信息 / 认证状态 / TCP 延迟 / DNS / 下载测速 / 出口 IP / **单流 vs 多流限速检测** / 健康度评分），双击即跑。
- `docs/08-bench.md` 新增「本校实测：单流被压，多流能叠」，含 6 组实测数据与判定阈值。
- README 顶部新增「不想麻烦？直接下载，双击就完事」区块，给出两个 raw 直链。

### 修复
- 网络体检 bat 窗口标题乱码：`title` 行原本排在 `chcp 65001` 之前，cmd 按 GBK 解析 UTF-8 字节 → 乱码。改为 `chcp` 先执行、标题用 ASCII（`ZQAVC Net Check`）。

## [0.5.0] - 2026-11-28

- 新增 `docs/10-telecom-portal.md`：按外校实测报告解读电信「天翼校园网」类集中式 portal，给出与校内自建门户的区别表、现实可行路径排序、判读口诀。
- `oneclick/school-probe.ps1` 升 1.1.0：VERSION 常量化、302 最多跟随 3 跳、表单解析失败时回退候选页、输入框无 name 时取 id、缺陷自查 P0/P1/P2（AUTH-01/02/03、VIS-01/02/03、UPL-01、INFO-01、TLS-01，其中 AUTH-01/02 需真实 password 输入框门控）、网速基线（DNS/首包/下载 Mbps）、新增 `[3.5/5]` 页面脚本深挖与接口地图。
- `oneclick/START-HERE.bat` 重建并同步到 1.1.0。

## [0.5.0] - 2026-11-30

### 变更（结构性）
- **项目转为学校专属**：广东肇庆航空职业学院（肇庆航院）。
- README 标题、速查表、路线图改为本校口径，新增 `docs/11-zqavc.md` 校情档案（SSID / IP 段 / 门户 / BRAS / 认证常量 / 实测数据 / 同学使用步骤）。
- 新增 `oneclick/zqavc.bat`：双击即用，预设 `wlanacip=172.18.1.40 & wlanacname=4Q_Bras & vlan=1008`，自动补上本机 `wlanuserip` 与 `mac`。
- `oneclick/portal-bypass.ps1` 新增 `-FallbackPortal`：探测不到 302 时用预设门户补齐参数；新增 `Get-MacForIp` 按 IP 反查网卡 MAC。

## [0.4.2] - 2026-11-28

### 新增
- `DISCLAIMER.md`：免责声明 + AI 生成声明（生成方式、实测范围、用途限制、隐私、无担保、许可边界）。
- README 顶部醒目横幅：内容由 AI 辅助生成；「免责」章节扩写为「免责与 AI 生成声明」。
- GET-STARTED.md / SECURITY.md 同步加入 AI 生成提示。
## [0.4.1] - 2026-11-28

- 仓库维护：同步改为 Git Data API 单次提交，不再一个文件触发一次 CI。
- 修正 docs/07 里指向已重命名章节的坏链接。

格式参考 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/)，版本号遵循语义化版本。

## [0.4.0] - 2026-11-28

### 新增
- `tools/portal-doctor.js`：Node 版运维自检，9 类缺陷（HDR/AUTH/VIS/UPL/TLS/ENV），按 P0/P1/P2 排序，`--json` 可机器读，退出码 = P0 数量。默认只读，`--aggressive` 才发写入请求。
- `oneclick/portal-bypass.js`：Node 跨平台一键认证，绕开 PowerShell 执行策略；支持 `--dry-run` / `--mobile` / `--password` / `--force` / `--log` / `--save` / `--no-save` / `--local` / `--portal`。
- `tools/auth-status.js`：查在线状态（204 判定 + getAuthResult.do 尝试 + 上次账号），`--json`。
- `tools/redact.js`：日志脱敏，替换 IPv4/IPv6/MAC/手机号/身份证/邮箱/账号密码/长 hex，`--keep-ip` 可保留指定地址。
- `docs/09-troubleshoot.md`：八步排错树，每步都给可单独验证的命令。
- `oneclick/portal-cache.txt`：记录上次的认证地址，供 auth-status 复用（已加 .gitignore）。

### 变更
- `SECURITY.md` 补厚：范围定义、处理时效、私密报告路径、给运维的一句话。
- `oneclick/portal-bypass.ps1`：身份证地址码改为 10 省随机（此前写死一个区，日志里会聚簇）；新增 `-NoSave`。
- `tools/net-bench.js`：下载源改为阿里云/清华/中科大三源自动回退，支持 `--source`；新增 `--portal <ip:port>` 测内网 RTT，不再写死校内地址。

### 修复
- `portal-doctor.js`：已联网时误报 ENV-01 的问题。
- `auth-status.js`：`getAuthResult.do` 只支持 POST，GET 会 405 —— 改为 GET 失败后自动 POST，并去掉 HTML 里的样式噪音。

### 实测
- `portal-doctor.js` 在本机校园 WiFi 实跑：P0 3 / P1 3 / P2 1，退出码 3。
- `portal-bypass.js` 用已有账号实跑：认证成功 + 204，退出码 0。
- `net-bench.js` 实跑：DNS 19.1 ms、TCP 24.0 ms、下载 7.92 Mbps（3 秒窗口）、IPv6 FAIL。

## [0.3.0] - 2026-11-28

### 新增
- `tools/net-bench.js`：零依赖网络体检，测 portal 拦截 / DNS / TCP RTT / 下载吞吐 / IPv6，支持 `--save` 与 `--compare` 做认证前后对比。
- `docs/08-bench.md`：体检方法论 + 本人实测数据 + "认证前应该是什么样"的对照表。
- `CONTRIBUTING.md`、`CHANGELOG.md`、`.editorconfig`。
- `.github/workflows/lint.yml`：CI 跑 `node --check` 与 PowerShell AST 语法解析。

### 变更
- `oneclick/portal-bypass.ps1` 升到 v2：
  - `-Mobile` / `-Password` 复用已有账号，跳过访客登记（适合掉线重连）。
  - `-Force`：忽略"已在线"，强制重新认证以刷新 MAC 绑定。
  - `-SaveTo`：默认把"时间 + 账号 + 密码 + 源地址 + 结果"追加到 `visitor-accounts.txt`。
  - `-LogFile`、`-Timeout`：逐步日志与超时控制。
  - 访客登记失败自动重试 3 次，手机号被占用时自动换号。
  - 支持自签证书 HTTPS portal。
  - 成功但出口未通时返回退出码 1，方便批处理判断。
- `oneclick/connect.bat`：加 `chcp 65001`、`where powershell` 检查、`%*` 参数透传、退出码回显。

### 修复
- README 里的章节链接全部指向 ASCII 文件名（此前指向中文名，站内跳转 404）。
- 探测逻辑：只有 204 / 短 200 才判定"已联网"，避免把 portal 页当成通网。

## [0.2.0] - 2026-11-28

### 新增
- `oneclick/`：双击即用的 `connect.bat` + `portal-bypass.ps1`。
- `tools/portal-doctor.ps1`：运维自检，8 条缺陷按 P0/P1 排序，退出码 = P0 数量。
- `.github/ISSUE_TEMPLATE/`：Bug 模板、portal 适配模板、config.yml。
- `docs/07-oneclick.md`。

## [0.1.0] - 2026-11-28

### 新增
- 六章行动记录：起点、九条死路、突破口、完整操作、代价与收尾、修复建议。
- `poc/`：`auth-check.js`、`visitor-register.js`。
- `SECURITY.md`、`LICENSE`（MIT）。