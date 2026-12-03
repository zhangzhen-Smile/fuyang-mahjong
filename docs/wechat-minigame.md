# 微信小游戏与云托管联通

AppID `wxdca083022bf2142f` 为**小游戏**账号。工程目录为 [`minigame/`](../minigame/)。

## 架构（云开发版）

```text
微信小游戏  -- wx.cloud.connectContainer -->  云托管服务 mahjong
              env: cloud1-d9gtg5jmw8dfae02a     (server.js)
网页浏览器  -- 公网域名 / 同服务 HTTP+WS ----^
```

- 小游戏：`minigame/`（Canvas + 云托管 WebSocket）
- 服务：根目录 `server.js`，Docker 部署到云托管
- 协议不变：`createRoom` / `joinRoom` / `startGame` / `action*` / `reconnect` / `ping`

## 配置

| 项 | 值 |
|----|-----|
| 云环境 ID | `cloud1-d9gtg5jmw8dfae02a` |
| 服务名 | `mahjong` |
| WS path | `/` |
| 探活 | `GET /health` |

见 [`minigame/js/config.js`](../minigame/js/config.js)。本地直连可设 `USE_CLOUD: false`。

## 双端一起改

| 改什么 | 改哪里 |
|--------|--------|
| 规则、结算、房间协议 | `server.js`（部署云托管） |
| 网页 UI | `index.html` |
| 小游戏 UI/操作手感 | `minigame/js/*` |
