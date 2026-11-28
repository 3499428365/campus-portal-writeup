---
name: 适配新的 portal 厂商
about: 你的学校不是 bossWeb 这一套，把现场信息交给我
title: '[portal] '
labels: enhancement
---

## 基本信息

| 项 | 值 |
|---|---|
| 认证页 `Server` 响应头 | （例：`bossWebV1.0.1`、`axe_bras/1.0`） |
| 认证页标题 | |
| 登录表单提交到哪个路径 | （例：`/webauth.do`） |
| 是否需要验证码 | 是 / 否 |
| 是否有访客登记入口 | 有（路径）/ 没有 |
| 访客登记是否需要管理员审核 | 是 / 否 / 不知道 |
| 认证一次后是否长期免认证（MAC 绑定） | 是 / 否 |

## 隐藏字段

把认证页里所有 `<input type="hidden">` 的 name 列出来（值可以打码）：

```
auth_type=0
pageid=18
...
```

## 请求样本（已脱敏）

```http
POST /webauth.do?... HTTP/1.1
Content-Type: application/x-www-form-urlencoded

userId=***&passwd=***&act=LOGIN
```

## 你希望发生什么

- [ ] 希望 `oneclick/` 支持这家厂商
- [ ] 希望 `tools/portal-doctor.ps1` 能审计这套系统
- [ ] 只是想把现场数据留个档

> 一句话说明这套系统的"信任锚点"交在了哪里（谁填的表、谁审核）。
