# 贡献指南

这个仓库的目标很单一：**把"校园网 portal 认证体系的结构性缺陷"讲清楚，并给出可复现的验证方式。**

## 什么样的 PR 会被合

| 类型 | 例子 |
|---|---|
| 适配新的 portal 厂商 | 你的学校不用 bossWeb，脚本跑不通，你补一个分支 |
| 修正失效的判断 | 某个探测条件在新版本上不成立了 |
| 补实测数据 | 在 docs/08-bench.md 里加一行你学校的对照数据（脱敏） |
| 修 bug | 脚本在某个 Windows 版本/语言环境下崩了 |
| 文档 | 某一步别人看不懂 |

## 什么样的不会

- 带真实校名、真实 IP、真实 MAC、真实学号/手机号的内容。
- 扫描器、爆破字典、批量注册工具。"一个能证明缺陷存在的最小脚本"就够，不做规模化利用。
- 只改格式的大规模重排。
- 新增运行时依赖。**所有脚本保持零依赖**：PowerShell 5.1 自带、Node 只用标准库。

## 编码约定（踩过坑的）

| 场景 | 规则 | 原因 |
|---|---|---|
| 仓库内文件名 | 全 ASCII | 中文名经 API 上传会变乱码，GitHub 上显示为 `???` |
| `.ps1` 含中文 | 存为 UTF-8 **带 BOM** | PowerShell 5.1 按 ANSI 解码，没 BOM 会把中文当乱码，报 `The string is missing the terminator` |
| `.ps1` 里的引号 | 别在双引号里写 `\\"` | PS 的转义符是反引号，`\\"` 会直接截断字符串 |
| 输出编码 | 脚本开头设 `[Console]::OutputEncoding = UTF8` | 否则 cmd 里中文变问号 |
| Node 脚本 | 只用 `require('node:...')` 标准库 | 别人 clone 下来就能跑，不用 npm i |

## 提交前自检

    # JS 语法
    node --check tools/net-bench.js

    # PS 语法（Windows 自带）
    powershell -NoProfile -Command "[System.Management.Automation.Language.Parser]::ParseFile('oneclick/portal-bypass.ps1',[ref]$null,[ref]$e); if($e){$e; exit 1}"

CI 会自动跑这两项，见 `.github/workflows/lint.yml`。

## 提交信息

    fix(oneclick): 绑定源地址在双网卡下失效
    docs(bench): 补认证前基线数据
    feat(tools): net-bench 增加 --json

## 报 issue

- 跑不通 → [Bug 模板](.github/ISSUE_TEMPLATE/bug_report.md)，务必填"卡在第几步"
- 不同厂商 → [适配模板](.github/ISSUE_TEMPLATE/portal_info.md)，填 Server 头和隐藏字段名

脱敏清单：校内 IP 段、portal 域名/IP、你的 MAC、账号、手机号、身份证、宿舍楼号。**贴日志前先过一遍。**
