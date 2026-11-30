# 一键认证（Windows）

## 本校用法（肇庆航院）

双击 `zqavc.bat`（单文件自解压，不需要旁边的 `portal-bypass.ps1`）。它已经把本校门户常量写死：

    portal      http://172.18.1.2:8888
    wlanacip    172.18.1.40
    wlanacname  4Q_Bras
    vlan        1008

本机 `wlanuserip` 与 `mac` 自动填。掉线重连：

    zqavc.bat -Mobile <上次的号> -Password <上次的密码>

详细校情见 [../docs/11-zqavc.md](../docs/11-zqavc.md)。

---

# 一键认证（Windows）## 用法双击 `connect.bat` 即可。脚本会：1. 自动识别无线网卡的 IP 与 MAC2. 探测当前是否被 captive portal 拦截，从 302 的 Location 里取出认证地址与全部参数3. 抓取认证页，解析所有隐藏字段4. 自动登记一个访客账号（信息随机生成）5. 用该账号提交认证6. 验证 `generate\\\\\\\_204` 是否返回 204成功后会打印账号密码，记下来，下次掉线可以直接复用。## 参数&#x20;   # 只看解析结果，不提交任何表单powershell -ExecutionPolicy Bypass -File portal-bypass.ps1 -DryRun&#x20;   # 手动指定认证地址与源地址（调试用）powershell -ExecutionPolicy Bypass -File portal-bypass.ps1 -PortalUrl "http://<host>:8888/webauth.do?<params>" -LocalIp <ip>## 注意事项* 脚本只发 HTTP 请求，不改注册表、不装驱动、不动网卡配置。* 需要 PowerShell 5.1（Windows 10/11 自带）。* 如果机器上同时插着网线（自带流量），脚本会把请求**绑定到无线网卡的源地址**，否则请求会走网线，永远看不到认证页。* 部分学校会记录登记来源的 IP/MAC，见 [../docs/05-cost.md](../docs/05-cost.md)。