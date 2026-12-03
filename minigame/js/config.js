module.exports = {
  /** 微信云托管 / 云开发环境 ID */
  CLOUD_ENV: "cloud1-d9gtg5jmw8dfae02a",
  /** 云托管服务名（控制台创建服务时保持一致） */
  CLOUD_SERVICE: "mahjong",
  /** WebSocket 路径，需与云托管服务监听路径一致 */
  CLOUD_WS_PATH: "/",
  /** true：小游戏经 wx.cloud.connectContainer 联机；false：直连 WS_URL（本地调试） */
  USE_CLOUD: true,
  /** 非云模式或网页兜底地址 */
  WS_URL: "wss://fuyang-mahjong.onrender.com",
  WEB_ORIGIN: "https://fuyang-mahjong.onrender.com",
  ATLAS: {
    path: "images/atlas.png",
    tw: 64,
    th: 86,
    cols: 10,
    rows: 4,
    map: {
      Man1: { c: 0, r: 0 }, Pin1: { c: 1, r: 0 }, Sou1: { c: 2, r: 0 },
      Man2: { c: 3, r: 0 }, Pin2: { c: 4, r: 0 }, Sou2: { c: 5, r: 0 },
      Man3: { c: 6, r: 0 }, Pin3: { c: 7, r: 0 }, Sou3: { c: 8, r: 0 },
      Man4: { c: 9, r: 0 }, Pin4: { c: 0, r: 1 }, Sou4: { c: 1, r: 1 },
      Man5: { c: 2, r: 1 }, Pin5: { c: 3, r: 1 }, Sou5: { c: 4, r: 1 },
      Man6: { c: 5, r: 1 }, Pin6: { c: 6, r: 1 }, Sou6: { c: 7, r: 1 },
      Man7: { c: 8, r: 1 }, Pin7: { c: 9, r: 1 }, Sou7: { c: 0, r: 2 },
      Man8: { c: 1, r: 2 }, Pin8: { c: 2, r: 2 }, Sou8: { c: 3, r: 2 },
      Man9: { c: 4, r: 2 }, Pin9: { c: 5, r: 2 }, Sou9: { c: 6, r: 2 },
      Ton: { c: 7, r: 2 }, Nan: { c: 8, r: 2 }, Shaa: { c: 9, r: 2 },
      Pei: { c: 0, r: 3 }, Chun: { c: 1, r: 3 }, Hatsu: { c: 2, r: 3 }, Haku: { c: 3, r: 3 }
    }
  }
};
