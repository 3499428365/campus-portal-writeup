# 变更记录

格式参考 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/)，版本号遵循语义化版本。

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
