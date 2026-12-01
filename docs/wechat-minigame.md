# 微信小游戏与网页版联通

AppID `wxdca083022bf2142f` 为**小游戏**账号，不能使用小程序 `web-view`。工程目录为 [`minigame/`](../minigame/)。

## 架构

```text
网页浏览器  --wss-->  fuyang-mahjong.onrender.com  <--wss--  微信小游戏
                         (server.js 同一房间)
```

- 网页：根目录 `index.html`
- 小游戏：`minigame/`（Canvas + `wx.connectSocket`）
- 协议相同：`createRoom` / `joinRoom` / `startGame` / `action*` / `reconnect` / `ping`

## 后台配置

- **socket 合法域名**：`wss://fuyang-mahjong.onrender.com`

## 双端一起改

| 改什么 | 改哪里 |
|--------|--------|
| 规则、结算、房间协议 | `server.js`（部署 Render） |
| 网页 UI | `index.html` |
| 小游戏 UI/操作手感 | `minigame/js/*` |

协议字段变更时，网页与小游戏客户端需同步调整发送/解析逻辑。
