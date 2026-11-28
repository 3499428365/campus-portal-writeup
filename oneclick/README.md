# 一键认证（Windows）

## 用法

双击 `connect.bat` 即可。脚本会：

1. 自动识别无线网卡的 IP 与 MAC
2. 探测当前是否被 captive portal 拦截，从 302 的 Location 里取出认证地址与全部参数
3. 抓取认证页，解析所有隐藏字段
4. 自动登记一个访客账号（信息随机生成）
5. 用该账号提交认证
6. 验证 `generate_204` 是否返回 204

成功后会打印账号密码，记下来，下次掉线可以直接复用。

## 参数

    # 只看解析结果，不提交任何表单
    powershell -ExecutionPolicy Bypass -File portal-bypass.ps1 -DryRun

    # 手动指定认证地址与源地址（调试用）
    powershell -ExecutionPolicy Bypass -File portal-bypass.ps1 -PortalUrl "http://<host>:8888/webauth.do?<params>" -LocalIp <ip>

## 注意事项

- 脚本只发 HTTP 请求，不改注册表、不装驱动、不动网卡配置。
- 需要 PowerShell 5.1（Windows 10/11 自带）。
- 如果机器上同时插着网线（自带流量），脚本会把请求**绑定到无线网卡的源地址**，否则请求会走网线，永远看不到认证页。
- 部分学校会记录登记来源的 IP/MAC，见 [../docs/05-cost.md](../docs/05-cost.md)。

## START-HERE.bat — 单文件、自解压、给别人用

把 `START-HERE.bat` 一个文件发给任何人，双击即可。它把 PowerShell 脚本嵌在自己体内，
运行时解压到 `%TEMP%`（失败则落到脚本同目录），跑完自动删除。

参数会原样透传，例如指定入口或延长超时：

```
START-HERE.bat -Portal http://172.18.1.2:8888/ -Timeout 5000
```

它一次跑完五步：本机环境 → 连通性与在线判断 → 认证入口与页面 → 常见入口试探 → 缺陷自查（P0/P1/P2）+ 网速基线。

输出：同目录下 `probe-YYYYMMDD-HHMMSS.txt`（UTF-8，已脱敏）。
报告八节：结论 / 本机环境 / 连通性 / 认证入口 / 入口试探 / 缺陷自查 / 网速基线 / 异常记录。
