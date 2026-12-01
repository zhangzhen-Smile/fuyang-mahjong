# 阜阳麻将 · 联机版

一个用 Node.js + 原生 WebSocket 写的网页版阜阳麻将，支持创建房间、邀请好友加入、AI 补位、开局对战。

- 前端：单文件 `index.html`（原生 JS + CSS，无构建步骤）
- 后端：`server.js`（Node.js + `ws`，负责房间、牌局状态与广播）
- 通信：浏览器与服务器之间走 **根路径 WebSocket**（`ws://` / `wss://` 自动跟随页面协议）
- 线上服务：`https://fuyang-mahjong.onrender.com`（网页与微信小游戏共用）
- 微信小游戏：`minigame/`（Canvas 客户端，说明见该目录 README 与 `docs/wechat-minigame.md`）

## 本地运行

```bash
npm install
PORT=8888 node server.js
# 打开 http://localhost:8888
```

默认端口 8080，可用环境变量 `PORT` 覆盖。服务器监听 `0.0.0.0`，局域网内其他设备可用 `http://<你的内网IP>:8888` 访问。

## 怎么玩

1. 打开页面，填写昵称，点「创建」生成房间号
2. 点「复制房号」，把 **链接 + 房号** 发给朋友
3. 朋友打开同一链接，填昵称、在「房间号」里输入房号，点「加入」
4. 人数不够可勾选「AI补位」（默认开启），关闭准备弹窗后在**底栏中央**点「开局」；开局后会先掷骰定庄再发牌

## 文件说明

| 文件 | 说明 |
|---|---|
| `index.html` | 前端页面（界面 + 交互 + WebSocket 客户端） |
| `server.js` | 后端服务（房间管理、牌局逻辑、消息广播） |
| `minigame/` | 微信小游戏（Canvas，对接同一 WebSocket 服务） |
| `docs/wechat-minigame.md` | 小游戏与网页双端联通说明 |
| `package.json` / `package-lock.json` | 依赖（仅 `ws`） |
| `start.sh` | 一键启动：拉起 node 服务并打印访问地址 |
| `tunnel.sh` | 公网隧道守护脚本（把本地 8888 映射到公网 https 地址） |
| `watch_url.sh` | 从隧道日志里提取当前公网地址写入 `public_url.txt` |

## 公网访问

本仓库附带的是「临时演示」方案：通过 SSH 反向隧道把本机的 8888 端口映射到一个公网 https 地址，适合朋友之间临时联机，**不适合作为长期线上服务**。

若要做正式部署，推荐任意支持 WebSocket 的托管平台（如 Railway、Render、Fly.io、云服务器 + Nginx），把 `node server.js` 作为常驻进程，并由平台分配域名或自行绑定域名（记得让反向代理转发 WebSocket 升级头 `Upgrade: websocket` / `Connection: upgrade`）。

## License

仅用于学习与朋友间娱乐。
