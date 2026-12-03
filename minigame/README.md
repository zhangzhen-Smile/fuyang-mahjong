# 若风休闲 · 微信小游戏（云开发版）

本目录是 **微信小游戏** 工程（`compileType: game`），Canvas 渲染，经 **微信云托管** `connectContainer` 联机。

- AppID：`wxdca083022bf2142f`
- 云环境：`cloud1-d9gtg5jmw8dfae02a`
- 云托管服务名：`mahjong`（与 `js/config.js` 中 `CLOUD_SERVICE` 一致）
- 玩法服务：仓库根目录 `server.js`（部署到云托管）

## 导入微信开发者工具

1. 打开微信开发者工具 → 选 **小游戏**
2. 导入目录：`D:\Web\SmallGame\minigame`
3. AppID：`wxdca083022bf2142f`

本地调试可在「详情 → 本地设置」勾选 **不校验合法域名**。使用云托管联机时一般**无需**再配 socket 合法域名。

## 云托管部署（联机服务）

1. 打开 [微信云托管](https://cloud.weixin.qq.com/) → 环境 `cloud1-d9gtg5jmw8dfae02a`
2. 新建服务，名称填 **`mahjong`**
3. 用本仓库根目录部署（含 `Dockerfile`、`server.js`、`index.html`、`tiles/`）
4. 容器端口 **80**，探活路径可用 `/health`
5. 小游戏内 `wx.cloud.init` + `connectContainer({ service: "mahjong", path: "/" })` 即可连上

本地若要直连旧 Render，把 `js/config.js` 里 `USE_CLOUD` 改为 `false`。

## 操作说明

- 大厅：昵称/房间号、创建 / 加入 / 开局；可开关 AI 补位、语音播报  
- AI 名：豆包 / 千问 / 文心  
- 牌桌：选手牌后出牌；碰/杠/胡/过  

## 目录

| 文件 | 说明 |
|------|------|
| `game.js` | 入口，初始化云环境 |
| `js/config.js` | 云环境 ID / 服务名 / 图集 |
| `js/net.js` | 云托管 WebSocket / 重连 / 心跳 |
| `js/main.js` | 界面与流程 |
| `js/voice.js` | 语音播报 |
| `js/tiles.js` | 牌面图集绘制 |
