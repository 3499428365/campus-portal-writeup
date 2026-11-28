# 08 · 网络体检：用数字证明"到底通没通"

这一章解决的问题很朴素：**在 portal 认证这件事上，"我感觉能上网"和"真的能上网"经常不是一回事。**

- 浏览器在 IPv4 黑洞上干等 30 秒，看起来像"网很卡"，其实是包全被丢了。
- 校园网给了一个 172.18.x.x 地址、还能 ping 通网关，看起来像"网络正常"，其实是 BRAS 的伪响应。
- 认证成功了，页面弹出"认证成功"，但出口策略还没放行，看起来像"成功了"，其实还得等。

所以要有一把尺子：**同一套测量，认证前跑一次、认证后跑一次，把两个文件比一下。**

## 工具

    node tools/net-bench.js                      # 自动识别网卡
    node tools/net-bench.js --local 172.18.233.22 # 手动指定源地址（机器上还有别的网卡时必用）
    node tools/net-bench.js --save before.json   # 存基线
    node tools/net-bench.js --compare before.json # 认证后再跑一次并对比

    node tools/net-bench.js --source tuna      # 换下载源：aliyun / tuna / ustc
    node tools/net-bench.js --portal 10.0.0.2:8080  # 顺便测校内认证服务器的 RTT

零依赖，Node 16+，Windows / macOS / Linux 都能跑。下载源默认三源自动回退（阿里云 → 清华 → 中科大），某个镜像挂了不影响结论。

## 它测什么

| 指标 | 方法 | 为什么要测这个 |
|---|---|---|
| Portal 拦截 | GET `generate_204`，看 204 还是 302 | 一行代码就知道"我到底在墙里还是墙外" |
| DNS 解析 | 解析 4 个域名取平均 | 被 portal 拦时 DNS 往往还能用，是最好的对照项 |
| TCP 握手 RTT | 对 3 个公网站点 :443 + portal 自身 :8888 测三次握手耗时 | 区分"链路通但被丢包"与"链路根本不通" |
| 下载吞吐 | 从公共镜像站限时拉 20MB 左右，算 Mbps + 首字节延迟 | 唯一能反映真实体验的数字 |
| IPv6 | 对 `[2400:3200::1]:53` 发起连接 | 很多校园 WiFi 根本不发全局 IPv6，得先确认 |

## 我的实测数据（供对照）

测量环境：宿舍 WLAN，Windows 笔记本，已认证状态，单一出口。

    Portal 拦截   已放行（generate_204 → 204）
    DNS 平均      26.7 ms      baidu 35.4 / bilibili 27.2 / taobao 21.9 / qq 22.2
    TCP 平均      40.8 ms      baidu 37.3 / qq 48.3 / taobao 64.5 / portal 13.2
    下载吞吐      46.87 Mbps   4.01 s 传 22.41 MB，首字节 71.7 ms
    IPv6          FAIL         该校 WiFi 不下发全局 IPv6，只有链路本地 fe80::

两条值得注意的：

1. **portal 自身 RTT 只有 13.2 ms**，而公网 37–65 ms。说明 portal 就在校内，认证慢不是网络慢，是服务端在干什么。
2. **IPv6 是 FAIL**。这条很重要：任何"走 IPv6 绕过"的方案在这张网上从第一步就走不通，早测早放弃，省两小时。

## 认证前应该是什么样

如果你在**还没认证**的时候跑这个工具，正常结果长这样：

    Portal 拦截   被拦截（generate_204 → 302 → /webauth.do?...）
    DNS 平均      几十 ms（常常还能用）
    TCP 平均      全部超时或极短（伪 SYN-ACK）
    下载吞吐      0 Mbps（或一直卡在首字节）
    IPv6          FAIL

四个特征凑齐，基本可以确诊"是 portal 拦的，不是网络坏了"。这就是 [01-起点](01-start.md) 里那三个判据的量化版。

## 对比模式

    node tools/net-bench.js --compare before.json

输出会打成 `+46.9 Mbps`、`302 → 204` 这种形式。把这份输出贴进 issue，比"我这边上不了网"有用一百倍。

## 边界

- 下载测的是**公共镜像站**，不代表你学校出口的全部带宽，只代表"这台机器此刻能拿到多少"。
- 单次测量有抖动，要结论就多跑几次取中位数。
- 工具只发 DNS / TCP / HTTP 请求，不扫描、不探测端口范围，不会触发 IDS 的端口扫描告警。

## 和另外两个工具的关系

    tools/net-bench.js     ← 我现在通不通？多快？（黑盒，测量）
    tools/portal-doctor.ps1← 这套 portal 有哪些设计缺陷？（白盒，审计）
    oneclick/             ← 直接把它过了（利用）