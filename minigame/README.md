# 阜阳麻将 · 微信小游戏

本目录是 **微信小游戏** 工程（`compileType: game`），用 Canvas 渲染，通过 `wx.connectSocket` 连接与网页版相同的 Render 服务。

- AppID：`wxdca083022bf2142f`（小游戏账号）
- 服务：`wss://fuyang-mahjong.onrender.com`
- 玩法/协议改动：改仓库根目录 `index.html` + `server.js` 并部署 Render；本小游戏只对接同一套消息
- 开局掷骰：服务端会在掷骰仪式结束后再让 AI 出牌（需部署最新 `server.js`）

## 导入微信开发者工具

1. 打开微信开发者工具  
2. 选 **小游戏**（不要选小程序）  
3. 导入目录：`D:\Web\SmallGame\minigame`  
4. AppID 填 `wxdca083022bf2142f`

本地调试可在「详情 → 本地设置」勾选 **不校验合法域名**（`project.private.config.json` 已默认 `urlCheck: false`）。

## 真机必配：socket 合法域名

1. [微信公众平台](https://mp.weixin.qq.com) → 该小游戏  
2. **开发 → 开发管理 → 开发设置 → 服务器域名**  
3. **socket 合法域名** 添加：`wss://fuyang-mahjong.onrender.com`  
4. 若还要从本包外拉资源，再配置 downloadFile 合法域名（当前牌面 atlas 已打进包内，一般不必）  
5. **语音播报**真机需在 **downloadFile 合法域名** 添加：`https://dict.youdao.com`（在线 TTS；本地调试可关域名校验）

## 操作说明

- 大厅：点昵称/房间号调出键盘，创建 / 加入 / 开局；可开关 **AI补位**、**语音播报**  
- 牌桌：点选手牌，再点「出牌」；可胡/碰/杠/过；出牌与碰杠胡会语音播报  
- 可与浏览器打开的网页版进入同一房间联机  

## 目录

| 文件 | 说明 |
|------|------|
| `game.js` / `game.json` | 小游戏入口与配置 |
| `js/main.js` | 界面与流程 |
| `js/net.js` | WebSocket 连接/重连/心跳 |
| `js/voice.js` | 语音播报（在线 TTS） |
| `js/tiles.js` | 牌面图集绘制 |
| `images/atlas.png` | 牌面图集 |
