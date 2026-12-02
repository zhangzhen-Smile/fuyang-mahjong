const { createNet } = require("./net");
const { dp, T, roundRectPath } = require("./tiles");
const { computeLayout } = require("./layout");
const { createDiceCeremony, diceKey } = require("./dice");
const { createVoice } = require("./voice");

const Voice = createVoice();

const SESS_KEY = "fy_mj_sess_v1";
const canvas = wx.createCanvas();
const ctx = canvas.getContext("2d");

function getWindowSize() {
  try {
    if (wx.getWindowInfo) {
      const w = wx.getWindowInfo();
      return { W: w.windowWidth, H: w.windowHeight, dpr: w.pixelRatio || 1 };
    }
  } catch (_e) {}
  const sys = wx.getSystemInfoSync();
  return { W: sys.windowWidth, H: sys.windowHeight, dpr: sys.pixelRatio || 1 };
}

let { W, H, dpr } = getWindowSize();
let L = computeLayout(W, H);

function resizeCanvas() {
  const sz = getWindowSize();
  W = sz.W;
  H = sz.H;
  dpr = sz.dpr || 1;
  canvas.width = Math.floor(W * dpr);
  canvas.height = Math.floor(H * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  L = computeLayout(W, H);
}

resizeCanvas();

const state = {
  screen: "lobby",
  conn: "未连接",
  toast: "",
  toastUntil: 0,
  name: "玩家",
  roomInput: "",
  roomId: null,
  seat: null,
  reconnectToken: null,
  aiFill: true,
  aiDelayMs: 2000,
  game: null,
  se: -1,
  buttons: [],
  editing: null,
  turnInfo: "等待连接",
  _lastEv: 0,
  endModalDismissed: false,
  showHint: false,
  showRoom: false,
  hintScroll: 0,
  newDrawIdx: -1,
  prevHandLen: -1,
  swipe: null,
  lastDiceKey: "",
  lastSpokenDiscardKey: null,
  /** 出牌飞入中央 / 下家再出时向两侧散开 */
  discardAnim: {
    focusKey: null,
    focusTile: null,
    focusSeat: -1,
    focusBorn: 0,
    spread: []
  },
  openingHold: false,
  /** 冷启动读到的可续局会话；需用户点「继续上局」才重连，避免一打开就进房/掷骰 */
  pendingSession: null,
  /** 独立续局弹窗（与房间准备面板分离） */
  showResumeModal: false,
  /** 本次进程内曾进入后台，再次 onShow 时允许静默重连 */
  allowSilentReconnect: false
};

function seatAbsName(abs) {
  const p = state.game && state.game.players && state.game.players[abs];
  return (p && p.name) || ["东", "南", "西", "北"][abs] || ("座位" + abs);
}
function seatViewName(abs) {
  return ["你", "下家", "对家", "上家"][rel(abs)] || ("座位" + abs);
}
/** 界面展示名：优先用玩家/AI 昵称（豆包、千问、文心等），自己无昵称时显示「你」 */
function displaySeatName(abs) {
  const p = state.game && state.game.players && state.game.players[abs];
  if (p && p.name) return p.name;
  if (abs === state.seat) return state.name || "你";
  return seatViewName(abs);
}
/** 事件文案：自己的昵称换成「你」，其余保留豆包/千问/文心等原名 */
function localizeEventMessage(msg, g) {
  if (!msg || !g || !Array.isArray(g.players)) return msg;
  const me = g.players[state.seat];
  if (!me || !me.name) return msg;
  return String(msg).split(String(me.name)).join("你");
}
function relSeatTitle(r) {
  return ["你", "下家", "对家", "上家"][r] || "座位";
}
function seatRoleFromDealer(abs) {
  if (!state.game) return "座位";
  const d = state.game.dealer || 0;
  return ["庄家", "下家", "对家", "上家"][(abs - d + 4) % 4];
}

function syncSpokenDiscardKey(g) {
  if (!g || g.phase !== "playing") {
    state.lastSpokenDiscardKey = null;
    return;
  }
  const lp = g.lastPlayer;
  const la = lp >= 0 && g.discards ? g.discards[lp] : null;
  const li = la && la.length ? la.length - 1 : -1;
  state.lastSpokenDiscardKey = lp >= 0 && li >= 0 ? lp + "-" + li : null;
}

/** 对齐网页 dice-lock：仪式期间不展示手牌/牌河/操作（先掷骰，再揭牌） */
function viewGame(g) {
  if (!g) return g;
  if (!state.openingHold && !Dice.lock) return g;
  return Object.assign({}, g, {
    hand: [],
    handCounts: [0, 0, 0, 0],
    discards: [[], [], [], []],
    lastPlayer: -1,
    lastTile: null,
    melds: [[], [], [], []],
    availableActions: [],
    wallLeft: g.wallLeft,
    laizi: null,
    flipTile: null
  });
}

const Dice = createDiceCeremony({
  seatAbsName: displaySeatName,
  seatViewName,
  seatRoleFromDealer,
  speakEvent(msg) {
    Voice.speakEvent(msg);
  },
  onDone() {
    // 对齐网页：仪式结束才「揭开」手牌；若服务端 diceRevealUntil 未到，再稍等
    const until = state.game && state.game.diceRevealUntil;
    const left = until ? Math.max(0, until - Date.now()) : 0;
    const release = () => {
      state.openingHold = false;
      syncSpokenDiscardKey(state.game);
    };
    if (left > 40) setTimeout(release, left);
    else release();
  }
});

function toast(msg) {
  // 掷骰锁期间不打断仪式（网页 dice-lock 时也不应刷出牌提示）
  if (Dice.lock || state.openingHold) {
    if (/出牌|碰|杠|胡|摸/.test(String(msg || ""))) return;
  }
  state.toast = String(msg || "");
  state.toastUntil = Date.now() + 2200;
}

function persist() {
  try {
    if (state.roomId == null || state.seat == null || !state.reconnectToken) {
      wx.removeStorageSync(SESS_KEY);
      return;
    }
    wx.setStorageSync(SESS_KEY, {
      roomId: state.roomId,
      seat: state.seat,
      token: state.reconnectToken,
      name: state.name || "玩家"
    });
  } catch (_e) {}
}

function restore() {
  try {
    const s = wx.getStorageSync(SESS_KEY);
    if (!s || s.roomId == null || s.seat == null || !s.token) return;
    // 冷启动只挂起会话，不自动进房；房间号不预填到输入框（离开后保持空白）
    state.pendingSession = {
      roomId: s.roomId,
      seat: s.seat,
      token: s.token,
      name: s.name || "玩家"
    };
    if (s.name) state.name = s.name;
    state.showResumeModal = true;
  } catch (_e) {}
}

/** 清本地会话凭证（存储 + pending） */
function clearSession() {
  state.reconnectToken = null;
  state.pendingSession = null;
  state.showResumeModal = false;
  state.allowSilentReconnect = false;
  try { wx.removeStorageSync(SESS_KEY); } catch (_e) {}
}

/** 回到干净大厅：牌局/掷骰/房间号等一并复位 */
function resetToLobby(opts) {
  const o = opts || {};
  if (Dice && typeof Dice.stop === "function") Dice.stop();
  state.roomId = null;
  state.seat = null;
  state.game = null;
  state.screen = "lobby";
  state.showRoom = false;
  state.showHint = false;
  state.openingHold = false;
  state.se = -1;
  state._lastEv = 0;
  state.lastSpokenDiscardKey = null;
  state.lastDiceKey = "";
  state.newDrawIdx = -1;
  state.endModalDismissed = false;
  state.hintScroll = 0;
  state.editing = null;
  if (o.clearRoomInput !== false) state.roomInput = "";
  if (o.clearSession !== false) clearSession();
  else {
    state.pendingSession = null;
    state.showResumeModal = false;
  }
}

function continuePendingSession() {
  const s = state.pendingSession;
  if (!s) return toast("没有可继续的对局");
  state.roomId = s.roomId;
  state.seat = s.seat;
  state.reconnectToken = s.token;
  if (s.name) state.name = s.name;
  state.roomInput = String(s.roomId);
  state.pendingSession = null;
  state.showResumeModal = false;
  state.showRoom = false;
  state.allowSilentReconnect = false;
  persist();
  net.send("reconnect", {
    roomId: state.roomId,
    seat: state.seat,
    token: state.reconnectToken,
    name: state.name || "玩家"
  });
  toast("正在回到房间 " + state.roomId);
}

function discardPendingSession() {
  try { wx.hideKeyboard(); } catch (_e) {}
  resetToLobby({ clearRoomInput: true, clearSession: true });
  toast("已离开上次房间");
}

function seatIdx() {
  const s = state.seat;
  if (s == null) return null;
  const n = typeof s === "number" ? s : parseInt(s, 10);
  return Number.isFinite(n) ? n : null;
}
function mapAbs(r) {
  const si = seatIdx();
  return si == null ? r : (si + r) % 4;
}
function rel(a) {
  const si = seatIdx();
  return si == null ? a : (a - si + 4) % 4;
}

function updateTurnInfo(g) {
  if (!g) {
    state.turnInfo = state.roomId ? ("房间 " + state.roomId) : "等待连接";
    return;
  }
  if (Dice.lock) state.turnInfo = "掷骰中，稍后发牌";
  else if (g.phase === "lobby") state.turnInfo = "等待开局";
  else if (g.phase === "ended") state.turnInfo = "本局结束";
  else if (g.phase === "playing") {
    const r = rel(g.current);
    state.turnInfo = r === 0 ? "你的回合" : (displaySeatName(mapAbs(r)) + "回合");
  } else state.turnInfo = "对局中";
}

/** 开局瞬间：尚无出牌/副露，才适合播掷骰仪式 */
function isFreshOpeningBoard(s) {
  if (!s || s.phase !== "playing") return false;
  const ds = s.discards || [];
  for (let i = 0; i < 4; i++) {
    if (ds[i] && ds[i].length) return false;
  }
  const ms = s.melds || [];
  for (let i = 0; i < 4; i++) {
    if (ms[i] && ms[i].length) return false;
  }
  return true;
}

/** 是否应播放掷骰（纯逻辑，便于自测） */
function shouldPlayDice(prev, next) {
  if (!prev || !next || !next.dice || next.phase !== "playing") return false;
  if (!isFreshOpeningBoard(next)) return false;
  const prevDice = prev.dice ? diceKey(prev.dice, prev.round) : "";
  const nextDice = diceKey(next.dice, next.round);
  if (!nextDice || nextDice === prevDice) return false;
  return prev.phase !== "playing" || prevDice !== nextDice;
}

const net = createNet({
  status(t) { state.conn = t; },
  open() {
    // 仅「本局进程内从后台回来」或用户已点继续上局后才静默重连；冷启动不自动进房
    if (
      state.allowSilentReconnect &&
      state.roomId != null &&
      state.seat != null &&
      state.reconnectToken
    ) {
      net.send("reconnect", {
        roomId: state.roomId,
        seat: state.seat,
        token: state.reconnectToken,
        name: state.name || "玩家"
      });
    }
  },
  message(m) {
    if (m.type === "joined") {
      state.roomId = m.payload.roomId;
      state.seat = m.payload.seat;
      if (m.payload.reconnectToken) state.reconnectToken = m.payload.reconnectToken;
      state.roomInput = state.roomId;
      state.pendingSession = null;
      state.showResumeModal = false;
      state.showRoom = false;
      persist();
      toast(m.payload.reconnected ? ("已重连 " + state.roomId) : ("已加入 " + state.roomId));
      return;
    }
    if (m.type === "error") {
      const msg = (m.payload && m.payload.message) || "操作失败";
      toast(msg);
      if (/重连凭证无效|房间不存在|已解散|重连失败/.test(msg)) {
        resetToLobby({ clearRoomInput: true, clearSession: true });
      }
      return;
    }
    if (m.type === "state") {
      const prev = state.game;
      const s = m.payload;
      // 新摸牌高亮
      if (prev && Array.isArray(prev.hand) && s && Array.isArray(s.hand) && s.hand.length === prev.hand.length + 1) {
        const cnt = {};
        for (let i = 0; i < prev.hand.length; i++) cnt[prev.hand[i]] = (cnt[prev.hand[i]] || 0) + 1;
        let drawn = null;
        for (let j = 0; j < s.hand.length; j++) {
          const t = s.hand[j];
          cnt[t] = (cnt[t] || 0) - 1;
          if (cnt[t] < 0) { drawn = t; break; }
        }
        state.newDrawIdx = drawn != null ? s.hand.lastIndexOf(drawn) : s.hand.length - 1;
      } else if (!s || !Array.isArray(s.hand) || (prev && Array.isArray(prev.hand) && s.hand.length <= prev.hand.length)) {
        state.newDrawIdx = -1;
      }
      const showDice = shouldPlayDice(prev, s);
      if (s && s.phase !== "ended") state.endModalDismissed = false;
      state.game = s;
      updateTurnInfo(s);
      // 有牌局状态后固定在牌桌；房间用浮层，避免点「房间」后无法返回
      if (s) state.screen = "table";
      if (showDice) {
        state.showRoom = false;
        state.showHint = false;
        state.openingHold = true;
        state.lastSpokenDiscardKey = null;
        state.discardAnim = { focusKey: null, focusTile: null, focusSeat: -1, focusBorn: 0, spread: [] };
        Dice.start(s.dice, s.round);
      }
      if (s && s.phase === "ended" && prev && prev.phase !== "ended") {
        state.showRoom = false;
        state.showHint = false;
        state.endModalDismissed = false;
        const wname = (s.winner != null) ? displaySeatName(s.winner) : "";
        if (s.winType === "draw") toast("流局");
        else if (s.winner === state.seat) {
          toast(s.gangFlower ? "杠上开花，你胡了" : "你胡了");
          Voice.speakEvent(s.gangFlower ? "杠上开花" : "自摸胡牌");
        } else if (wname) {
          toast((s.gangFlower ? "杠上开花 · " : "") + wname + " 胡了");
          Voice.speakEvent(s.gangFlower ? "杠上开花" : "点炮胡");
        }
      }
      if (s && s.events && s.events.length) {
        const ev = s.events[s.events.length - 1];
        if (ev && ev.message && ev.ts > (state._lastEv || 0)) {
          state._lastEv = ev.ts;
          const diceBusy = showDice || Dice.lock || state.openingHold;
          if (s.phase === "ended" && prev && prev.phase !== "ended") {
            // 终局主提示已处理
          } else if (diceBusy) {
            // 掷骰仪式中不刷出牌/开局碎提示（与网页 dice-lock 一致）
          } else if (!/掷骰|定庄|开牌|续庄|连庄|牌局开始|翻牌/.test(ev.message)) {
            const tip = localizeEventMessage(ev.message, s);
            toast(tip);
            Voice.speakEvent(tip);
          }
        }
      }
      // 最新出牌播报（仪式期间不播，结束后从当前牌河同步，不补播积压）
      if (s && s.phase === "playing" && !Dice.lock && !state.openingHold) {
        const lp = s.lastPlayer;
        const la = lp >= 0 && s.discards ? s.discards[lp] : null;
        const li = la && la.length ? la.length - 1 : -1;
        const latestKey = lp >= 0 && li >= 0 ? lp + "-" + li : null;
        if (latestKey && latestKey !== state.lastSpokenDiscardKey) {
          state.lastSpokenDiscardKey = latestKey;
          Voice.speakDiscard(lp, dp(la[li]));
        }
      }
      if (s && s.phase !== "playing") state.lastSpokenDiscardKey = null;
    }
  }
});

function fmtChipDelta(n) {
  const x = Math.round(Number(n) || 0);
  if (x > 0) return "+" + x;
  return String(x);
}

function allTileTypes() {
  const t = [];
  for (let i = 1; i <= 9; i++) {
    t.push("wan_" + i);
    t.push("tong_" + i);
    t.push("tiao_" + i);
  }
  for (let i = 1; i <= 7; i++) t.push("h_" + i);
  return t;
}

function visibleMeldTiles(m) {
  const ts = (m && Array.isArray(m.tiles)) ? m.tiles : [];
  if (m && m.type === "gang") return ts.slice(0, 4);
  if (ts.length <= 3) return ts.slice();
  return ts.slice(0, 3);
}

function handCountOf(g, abs) {
  if (!g) return 0;
  if (Array.isArray(g.handCounts) && Number.isFinite(g.handCounts[abs])) return g.handCounts[abs];
  if (Array.isArray(g.hands)) {
    if (typeof g.hands[abs] === "number") return g.hands[abs];
    if (Array.isArray(g.hands[abs])) return g.hands[abs].length;
  }
  if (abs === state.seat && Array.isArray(g.hand)) return g.hand.length;
  return 0;
}

function getShowdownHand(g, abs) {
  if (!g || g.phase !== "ended") return null;
  if (g.allHands && Array.isArray(g.allHands[abs])) return g.allHands[abs].slice();
  if (abs === state.seat && Array.isArray(g.hand)) return g.hand.slice();
  return null;
}

function buildHintRows(g) {
  const types = allTileTypes();
  const cnt = {};
  for (let i = 0; i < types.length; i++) cnt[types[i]] = 4;
  function dec(t) {
    if (cnt[t] === undefined) return;
    cnt[t] = Math.max(0, cnt[t] - 1);
  }
  const hand = g.hand || [];
  for (let i = 0; i < hand.length; i++) dec(hand[i]);
  for (let p = 0; p < 4; p++) {
    const ds = (g.discards && g.discards[p]) || [];
    for (let i = 0; i < ds.length; i++) dec(ds[i]);
    const ms = (g.melds && g.melds[p]) || [];
    for (let m = 0; m < ms.length; m++) {
      const vt = visibleMeldTiles(ms[m]);
      for (let j = 0; j < vt.length; j++) dec(vt[j]);
    }
  }
  const dt = g.deadTailTiles || [];
  for (let i = 0; i < dt.length; i++) dec(dt[i]);
  const rows = [];
  for (let i = 0; i < types.length; i++) {
    const t = types[i];
    if (cnt[t] > 0) rows.push({ tile: t, left: cnt[t], lz: !!(g.laizi && t === g.laizi) });
  }
  return { rows, dead: dt.slice() };
}

function aiConfig() {
  return { aiFillEnabled: !!state.aiFill, aiDelayMs: state.aiDelayMs };
}

function addBtn(list, id, label, x, y, w, h, enabled, style) {
  list.push({ id, label, x, y, w, h, enabled: enabled !== false, style: style || "primary" });
}

function hitButtons(x, y) {
  const list = state.buttons || [];
  for (let i = list.length - 1; i >= 0; i--) {
    const b = list[i];
    if (x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) return b;
  }
  return null;
}

function fillRound(x, y, w, h, r, fill, stroke, lw) {
  roundRectPath(ctx, x, y, w, h, r);
  if (fill) {
    ctx.fillStyle = fill;
    ctx.fill();
  }
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lw || 1;
    ctx.stroke();
  }
}

function drawPill(x, y, w, h, text, opts) {
  const o = opts || {};
  fillRound(x, y, w, h, h / 2, o.fill || "rgba(0,0,0,.28)", o.stroke || "rgba(232,184,75,.22)", o.lw || 1);
  ctx.fillStyle = o.color || "#f0e0c0";
  ctx.font = (o.bold ? "bold " : "") + (o.fs || 11) + "px sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(text, x + w / 2, y + h / 2 + 0.5);
}

function draw3DButton(b) {
  const enabled = b.enabled !== false;
  const styles = {
    primary: ["#3ccf7a", "#1f9a55", "#0c5230", "#d8ffe8"],
    danger: ["#ff6b5b", "#d94133", "#7a1c14", "#ffe4e0"],
    warn: ["#ffc04d", "#e09a12", "#7a5208", "#fff1d0"],
    gang: ["#c07bff", "#8e44d8", "#4a1f78", "#f0e0ff"],
    mute: ["#9aa5a8", "#6b7578", "#3a4244", "#eef1f2"],
    ghost: ["rgba(255,255,255,.18)", "rgba(255,255,255,.08)", "rgba(0,0,0,.28)", "#f5e6c8"]
  };
  const pal = styles[b.style] || styles.primary;
  const r = Math.min(12, b.h * 0.32);
  ctx.save();
  if (!enabled) ctx.globalAlpha = 0.42;
  fillRound(b.x, b.y + 3, b.w, b.h, r, pal[2]);
  const grd = ctx.createLinearGradient(b.x, b.y, b.x, b.y + b.h);
  grd.addColorStop(0, pal[0]);
  grd.addColorStop(0.55, pal[1]);
  grd.addColorStop(1, pal[1]);
  fillRound(b.x, b.y, b.w, b.h, r, grd);
  // top gloss
  ctx.save();
  roundRectPath(ctx, b.x + 1, b.y + 1, b.w - 2, Math.max(6, b.h * 0.42), r);
  ctx.fillStyle = "rgba(255,255,255,.18)";
  ctx.fill();
  ctx.restore();
  fillRound(b.x, b.y, b.w, b.h, r, null, "rgba(255,255,255,.18)", 1);
  ctx.fillStyle = b.style === "ghost" ? pal[3] : "#fff";
  ctx.font = "bold " + Math.max(13, Math.round(b.h * 0.38)) + "px sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.shadowColor = "rgba(0,0,0,.35)";
  ctx.shadowBlur = 2;
  ctx.shadowOffsetY = 1;
  ctx.fillText(b.label, b.x + b.w / 2, b.y + b.h / 2 - 0.5);
  ctx.restore();
}

function drawBackground() {
  const grd = ctx.createRadialGradient(W * 0.5, H * 0.38, 20, W * 0.5, H * 0.55, Math.max(W, H) * 0.82);
  grd.addColorStop(0, "#1f7a45");
  grd.addColorStop(0.42, "#0f4a2c");
  grd.addColorStop(0.78, "#0a2c1a");
  grd.addColorStop(1, "#06160e");
  ctx.fillStyle = grd;
  ctx.fillRect(0, 0, W, H);
  // subtle felt grain
  ctx.save();
  ctx.globalAlpha = 0.045;
  for (let i = 0; i < 90; i++) {
    const x = (i * 97 + 13) % W;
    const y = (i * 53 + 29) % H;
    ctx.fillStyle = i % 2 ? "#fff" : "#000";
    ctx.fillRect(x, y, 2, 2);
  }
  ctx.restore();
  // vignette
  const vig = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.2, W / 2, H / 2, Math.max(W, H) * 0.72);
  vig.addColorStop(0, "rgba(0,0,0,0)");
  vig.addColorStop(1, "rgba(0,0,0,.38)");
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, W, H);
}

function drawTableFrame() {
  const t = L.areas.table;
  const rr = 20;
  // outer wood shelf
  const wood = ctx.createLinearGradient(t.x, t.y, t.x + t.w, t.y + t.h);
  wood.addColorStop(0, "#6e4224");
  wood.addColorStop(0.35, "#8a5730");
  wood.addColorStop(0.7, "#5c381c");
  wood.addColorStop(1, "#4a2c14");
  fillRound(t.x, t.y, t.w, t.h, rr, wood);
  // inner gold rail
  fillRound(t.x + 5, t.y + 5, t.w - 10, t.h - 10, rr - 3, null, "rgba(232,184,75,.55)", 2);
  // felt
  const felt = ctx.createRadialGradient(t.x + t.w * 0.5, t.y + t.h * 0.4, 12, t.x + t.w * 0.5, t.y + t.h * 0.48, t.w * 0.58);
  felt.addColorStop(0, "#2f9a58");
  felt.addColorStop(0.45, "#176b3a");
  felt.addColorStop(1, "#0c3d24");
  fillRound(t.x + 10, t.y + 10, t.w - 20, t.h - 20, rr - 6, felt);
  // soft table light
  ctx.save();
  roundRectPath(ctx, t.x + 10, t.y + 10, t.w - 20, t.h - 20, rr - 6);
  ctx.clip();
  const spot = ctx.createRadialGradient(t.x + t.w * 0.5, t.y + t.h * 0.32, 8, t.x + t.w * 0.5, t.y + t.h * 0.4, t.w * 0.42);
  spot.addColorStop(0, "rgba(255,255,220,.10)");
  spot.addColorStop(1, "rgba(255,255,220,0)");
  ctx.fillStyle = spot;
  ctx.fillRect(t.x, t.y, t.w, t.h);
  ctx.restore();
  // inner stitch line
  fillRound(t.x + 14, t.y + 14, t.w - 28, t.h - 28, rr - 8, null, "rgba(210,160,90,.22)", 1);
}

function drawTopbar(g) {
  const a = L.areas.topbar;
  const bar = ctx.createLinearGradient(0, 0, 0, a.h);
  bar.addColorStop(0, "rgba(24,16,8,.94)");
  bar.addColorStop(1, "rgba(8,18,12,.78)");
  ctx.fillStyle = bar;
  ctx.fillRect(a.x, a.y, a.w, a.h);
  ctx.strokeStyle = "rgba(232,184,75,.2)";
  ctx.beginPath();
  ctx.moveTo(0, a.h - 0.5);
  ctx.lineTo(W, a.h - 0.5);
  ctx.stroke();

  // brand
  const bx = 12, bh = 26, by = (a.h - bh) / 2, bw = 78;
  fillRound(bx, by, bw, bh, 8, "rgba(232,184,75,.14)", "rgba(232,184,75,.4)", 1);
  ctx.textBaseline = "middle";
  ctx.textAlign = "center";
  ctx.font = "bold " + Math.max(12, L.uiFs + 1) + "px sans-serif";
  ctx.fillStyle = "#ffe7a8";
  ctx.fillText("若风休闲", bx + bw / 2, by + bh / 2);

  const rnd = g ? (g.round || 1) : 1;
  const dlr = g ? ["东", "南", "西", "北"][rel(g.dealer || 0)] : "-";
  const wall = g ? (Dice.lock ? "--" : (g.wallLeft || 0)) : "-";
  const room = g && g.roomId ? g.roomId : (state.roomId || "-");
  let px = bx + bw + 10;
  const ph = 22;
  const py = (a.h - ph) / 2;
  const pills = g && g.phase === "lobby"
    ? ["等待开局", "房 " + room]
    : ["第" + rnd + "局", "庄·" + dlr, "余 " + wall, "房 " + room];
  ctx.font = (L.uiFs - 1) + "px sans-serif";
  const maxPillX = W * 0.58;
  for (let i = 0; i < pills.length; i++) {
    const tw = Math.max(48, ctx.measureText(pills[i]).width + 16);
    if (px + tw > maxPillX) break;
    drawPill(px, py, tw, ph, pills[i], { fs: L.uiFs - 1, color: "#e8dcc0" });
    px += tw + 6;
  }

  if (g && g.laizi && !Dice.lock && g.phase === "playing") {
    const tw = 17, th = 24;
    const lx = Math.min(px + 4, W * 0.6);
    T.drawFace(ctx, g.laizi, lx, (a.h - th) / 2, tw, th, { lz: true });
    ctx.fillStyle = "#e8b84b";
    ctx.font = "bold 10px sans-serif";
    ctx.textAlign = "left";
    ctx.fillText("赖", lx + tw + 3, a.h / 2);
  }

  const online = state.conn.indexOf("已连接") >= 0;
  const toastOn = !!(state.toast && Date.now() < state.toastUntil);
  ctx.textAlign = "right";
  // 顶栏提示弹框出现时，右侧回合文案让位，避免叠字
  if (!toastOn) {
    ctx.fillStyle = "#ffe7a8";
    ctx.font = "bold " + L.uiFs + "px sans-serif";
    ctx.fillText(state.turnInfo, W - 14, a.h / 2 - 7);
  }
  ctx.fillStyle = online ? "#7ddea8" : "#c8b898";
  ctx.font = "10px sans-serif";
  ctx.fillText(state.conn, W - 14, a.h / 2 + (toastOn ? 0 : 9));
}

function chipOf(g, abs) {
  if (!g) return 100;
  if (Array.isArray(g.chips) && Number.isFinite(g.chips[abs])) return g.chips[abs];
  const p = g.players && g.players[abs];
  if (p && Number.isFinite(p.chips)) return p.chips;
  return 100;
}

/** 金色筹码图标 */
function drawChipIcon(x, y, r) {
  ctx.save();
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  const g = ctx.createRadialGradient(x - r * 0.3, y - r * 0.3, 1, x, y, r);
  g.addColorStop(0, "#ffe7a0");
  g.addColorStop(0.55, "#e8b84b");
  g.addColorStop(1, "#a87418");
  ctx.fillStyle = g;
  ctx.fill();
  ctx.strokeStyle = "rgba(255,245,200,.85)";
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(x, y, Math.max(2.5, r * 0.45), 0, Math.PI * 2);
  ctx.strokeStyle = "rgba(120,70,10,.55)";
  ctx.stroke();
  ctx.restore();
}

/**
 * 座位角标：上家/对家/下家/你 + 筹码图标与数量（AI 仅标 AI，不再用左右家）
 */
function drawSeatBadge(g, r, x, y, align) {
  const abs = mapAbs(r);
  const p = g.players && g.players[abs];
  const who = r === 0 ? "你" : displaySeatName(abs);
  const chips = chipOf(g, abs);
  const active = g.phase === "playing" && rel(g.current) === r;
  const isAI = !!(p && p.isAI);
  const offline = !!(p && p.connected === false);
  const chipText = String(chips);

  ctx.save();
  ctx.font = "bold 11px sans-serif";
  const whoW = ctx.measureText(who).width;
  ctx.font = "9px sans-serif";
  const tag = offline ? "离线" : (isAI ? "AI" : "");
  const tagW = tag ? ctx.measureText(tag).width + 6 : 0;
  ctx.font = "bold 11px sans-serif";
  const chipW = ctx.measureText(chipText).width;
  const iconR = 6;
  const padL = active ? 16 : 9;
  const padR = 9;
  const gap = 6;
  const want = padL + whoW + (tagW ? gap + tagW : 0) + gap + iconR * 2 + 4 + chipW + padR;
  const maxW = align === "center"
    ? L.areas.top.w * 0.92
    : Math.max(72, (L.side || 80) - 6);
  const tw = Math.min(want, maxW);
  const th = 24;
  let lx = x;
  if (align === "center") lx = x - tw / 2;
  if (align === "right") lx = x - tw;

  fillRound(
    lx, y - th / 2, tw, th, 12,
    active ? "rgba(232,184,75,.32)" : "rgba(0,0,0,.48)",
    active ? "rgba(232,184,75,.55)" : "rgba(255,255,255,.1)",
    1
  );
  if (active) {
    ctx.fillStyle = "#ffd27a";
    ctx.beginPath();
    ctx.arc(lx + 9, y, 3, 0, Math.PI * 2);
    ctx.fill();
  }

  let cx = lx + padL;
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillStyle = active ? "#fff3cc" : "#f0e0c0";
  ctx.font = "bold 11px sans-serif";
  ctx.fillText(who, cx, y);
  cx += whoW;

  if (tag) {
    cx += gap;
    const tbw = tagW;
    const tbh = 14;
    fillRound(cx - 3, y - tbh / 2, tbw, tbh, 7, offline ? "rgba(180,80,60,.45)" : "rgba(80,140,200,.35)", "rgba(255,255,255,.12)", 1);
    ctx.fillStyle = offline ? "#ffb4a0" : "#b8dcff";
    ctx.font = "9px sans-serif";
    ctx.fillText(tag, cx, y);
    cx += tbw;
  }

  cx += gap;
  drawChipIcon(cx + iconR, y, iconR);
  cx += iconR * 2 + 4;
  ctx.fillStyle = "#ffd27a";
  ctx.font = "bold 11px sans-serif";
  ctx.fillText(chipText, cx, y);
  ctx.restore();
}

function easeOutCubic(t) {
  const x = Math.max(0, Math.min(1, t));
  return 1 - Math.pow(1 - x, 3);
}

/** 落河收纳尺寸（散开后回到 1 倍） */
function discardPoolSize() {
  const dw = Math.max(14, L.dptW);
  const dh = Math.max(18, L.dptH);
  return { dw, dh };
}

/** 中央聚焦尺寸（1.5 倍） */
function discardFocusSize() {
  const base = discardPoolSize();
  const dw = Math.round(base.dw * 1.5);
  const dh = Math.round(base.dh * 1.5);
  return { dw, dh };
}

function discardSeatOrigin(seatAbs, dw, dh) {
  const r = rel(seatAbs);
  if (r === 0) {
    const b = L.areas.bottom;
    return { x: b.x + b.w / 2 - dw / 2, y: b.y + Math.max(8, b.h * 0.35) };
  }
  if (r === 1) {
    const s = L.areas.right;
    return { x: s.x + 4, y: s.y + s.h * 0.42 - dh / 2 };
  }
  if (r === 2) {
    const t = L.areas.top;
    return { x: t.x + t.w / 2 - dw / 2, y: t.y + Math.max(18, t.h * 0.45) };
  }
  const s = L.areas.left;
  return { x: s.x + Math.max(2, s.w - dw - 4), y: s.y + s.h * 0.42 - dh / 2 };
}

/** 相对座位：上家/对家 → 左收纳；我/下家 → 右收纳 */
function discardSideOfSeat(seatAbs) {
  const r = rel(seatAbs);
  return r === 2 || r === 3 ? "left" : "right";
}

function listDiscardTiles(g) {
  const tiles = [];
  for (let a = 0; a < 4; a++) {
    const ds = (g.discards && g.discards[a]) || [];
    for (let i = 0; i < ds.length; i++) {
      tiles.push({ t: ds[i], a, i, key: a + "-" + i, side: discardSideOfSeat(a) });
    }
  }
  return tiles;
}

function latestDiscardInfo(g) {
  if (!g || g.phase !== "playing") return null;
  const lp = g.lastPlayer;
  if (lp == null || lp < 0) return null;
  const la = (g.discards && g.discards[lp]) || [];
  if (!la.length) return null;
  const i = la.length - 1;
  return { key: lp + "-" + i, tile: la[i], seat: lp, i };
}

function syncDiscardAnim(g) {
  const anim = state.discardAnim;
  if (!g || g.phase === "lobby" || Dice.lock || state.openingHold) {
    anim.focusKey = null;
    anim.focusTile = null;
    anim.focusSeat = -1;
    anim.spread = [];
    return;
  }
  const latest = latestDiscardInfo(g);
  const now = Date.now();
  const focus = discardFocusSize();
  const c = L.areas.center;
  const cx = c.x + c.w / 2 - focus.dw / 2;
  const cy = c.y + c.h / 2 - focus.dh / 2;

  const live = {};
  const all = listDiscardTiles(g);
  for (let i = 0; i < all.length; i++) live[all[i].key] = true;
  anim.spread = (anim.spread || []).filter((s) => live[s.key] && now - s.t0 < 560);

  if (!latest) {
    anim.focusKey = null;
    anim.focusTile = null;
    anim.focusSeat = -1;
    return;
  }

  if (latest.key !== anim.focusKey) {
    if (anim.focusKey && anim.focusTile != null && live[anim.focusKey]) {
      anim.spread.push({
        key: anim.focusKey,
        tile: anim.focusTile,
        seat: anim.focusSeat,
        side: discardSideOfSeat(anim.focusSeat),
        t0: now,
        fromX: cx,
        fromY: cy,
        fromDw: focus.dw,
        fromDh: focus.dh
      });
    }
    const origin = discardSeatOrigin(latest.seat, focus.dw, focus.dh);
    anim.focusKey = latest.key;
    anim.focusTile = latest.tile;
    anim.focusSeat = latest.seat;
    anim.focusBorn = now;
    anim.focusFromX = origin.x;
    anim.focusFromY = origin.y;
  } else {
    anim.focusTile = latest.tile;
    anim.focusSeat = latest.seat;
  }
}

/**
 * 单侧收纳网格：在可放行列基础上再多 2 行 2 列，必要时略缩小牌面以装下
 */
function fitSideDiscardGrid(areaW, areaH, baseDw, baseDh) {
  const gap = 2;
  let cols = Math.max(3, Math.floor((areaW - 4) / (baseDw + gap))) + 2;
  let rows = Math.max(3, Math.floor((areaH - 4) / (baseDh + gap))) + 2;
  cols = Math.max(4, Math.min(cols, 10));
  rows = Math.max(4, Math.min(rows, 8));
  let dw = Math.floor((areaW - 4 - (cols - 1) * gap) / cols);
  let dh = Math.round(dw * (27 / 19));
  if (rows * (dh + gap) - gap > areaH - 4) {
    dh = Math.floor((areaH - 4 - (rows - 1) * gap) / rows);
    dw = Math.max(10, Math.round(dh * (19 / 27)));
    dh = Math.round(dw * (27 / 19));
  }
  dw = Math.max(10, Math.min(baseDw, dw));
  dh = Math.max(14, Math.min(baseDh, Math.round(dw * (27 / 19))));
  // 再用最终尺寸反推可容纳行列，保证不越界
  cols = Math.max(4, Math.floor((areaW - 4 + gap) / (dw + gap)));
  rows = Math.max(4, Math.floor((areaH - 4 + gap) / (dh + gap)));
  return { cols, rows, dw, dh, gap, maxShow: cols * rows };
}

function buildSideDiscardLayout(boxX, boxY, boxW, boxH, pool) {
  const focus = discardFocusSize();
  const midW = Math.max(focus.dw + 20, Math.min(boxW * 0.3, boxW * 0.36));
  const sideW = Math.max(72, (boxW - midW) / 2);
  const left = {
    side: "left",
    x: boxX + 6,
    y: boxY + 6,
    w: sideW - 8,
    h: boxH - 12
  };
  const right = {
    side: "right",
    x: boxX + boxW - sideW + 2,
    y: boxY + 6,
    w: sideW - 8,
    h: boxH - 12
  };
  left.grid = fitSideDiscardGrid(left.w, left.h, pool.dw, pool.dh);
  right.grid = fitSideDiscardGrid(right.w, right.h, pool.dw, pool.dh);
  return {
    left,
    right,
    mid: {
      x: boxX + sideW,
      w: midW,
      cx: boxX + boxW / 2,
      cy: boxY + boxH / 2
    }
  };
}

function sideSlotPos(area, flatIndex) {
  const g = area.grid;
  if (flatIndex < 0 || flatIndex >= g.maxShow) return null;
  const col = flatIndex % g.cols;
  const row = Math.floor(flatIndex / g.cols);
  // 左侧从右往左填，视觉上向中间聚拢；右侧从左往右填
  const drawCol = area.side === "left" ? g.cols - 1 - col : col;
  const x = area.x + drawCol * (g.dw + g.gap);
  const startY = area.y + Math.max(0, (area.h - (g.rows * (g.dh + g.gap) - g.gap)) / 2);
  const y = startY + row * (g.dh + g.gap);
  return { x, y, dw: g.dw, dh: g.dh };
}

function drawDiscardPool(g) {
  const c = L.areas.center;
  const pad = 10;
  const boxX = c.x + pad;
  const boxY = c.y + pad;
  const boxW = c.w - pad * 2;
  const boxH = Math.max(60, c.h - pad * 2 - 8);
  fillRound(boxX, boxY, boxW, boxH, 14, "rgba(4,24,14,.62)", "rgba(122,78,36,.9)", 2);
  fillRound(boxX + 3, boxY + 3, boxW - 6, boxH - 6, 12, null, "rgba(232,184,75,.28)", 1);
  const well = ctx.createLinearGradient(boxX, boxY, boxX, boxY + boxH);
  well.addColorStop(0, "rgba(255,255,255,.04)");
  well.addColorStop(0.5, "rgba(0,0,0,0)");
  well.addColorStop(1, "rgba(0,0,0,.18)");
  fillRound(boxX + 3, boxY + 3, boxW - 6, boxH - 6, 12, well);

  syncDiscardAnim(g);

  const pool = discardPoolSize();
  const focusSz = discardFocusSize();
  const tiles = listDiscardTiles(g);
  if (!tiles.length) {
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const cx = boxX + boxW / 2;
    const cy = boxY + boxH / 2;
    if (g.phase === "lobby") {
      ctx.fillStyle = "#ffe7a8";
      ctx.font = "bold 15px sans-serif";
      ctx.fillText("房间已就绪", cx, cy - 12);
      ctx.fillStyle = "rgba(220,200,160,.8)";
      ctx.font = "12px sans-serif";
      ctx.fillText("点击下方「开局」开始本局", cx, cy + 12);
    } else if (g.phase === "ended") {
      ctx.fillStyle = "rgba(232,210,160,.8)";
      ctx.font = "13px sans-serif";
      ctx.fillText("本局结束", cx, cy);
    } else {
      ctx.fillStyle = "rgba(232,210,160,.72)";
      ctx.font = "13px sans-serif";
      ctx.fillText("牌河空置 · 等待出牌", cx, cy);
    }
    return;
  }

  const anim = state.discardAnim;
  const now = Date.now();
  const focusKey = anim.focusKey;
  const spreading = {};
  for (let i = 0; i < (anim.spread || []).length; i++) {
    spreading[anim.spread[i].key] = anim.spread[i];
  }

  const sides = buildSideDiscardLayout(boxX, boxY, boxW, boxH, pool);
  // 微弱左右收纳区提示
  fillRound(sides.left.x - 2, sides.left.y - 2, sides.left.w + 4, sides.left.h + 4, 10, "rgba(0,0,0,.12)");
  fillRound(sides.right.x - 2, sides.right.y - 2, sides.right.w + 4, sides.right.h + 4, 10, "rgba(0,0,0,.12)");

  const leftTiles = [];
  const rightTiles = [];
  for (let i = 0; i < tiles.length; i++) {
    const item = tiles[i];
    if (item.key === focusKey) continue;
    if (item.side === "left") leftTiles.push(item);
    else rightTiles.push(item);
  }

  function drawSideTiles(area, list) {
    const maxShow = area.grid.maxShow;
    const startIdx = Math.max(0, list.length - maxShow);
    for (let i = startIdx; i < list.length; i++) {
      const item = list[i];
      const slotIndex = i - startIdx;
      const slot = sideSlotPos(area, slotIndex);
      if (!slot) continue;
      const sp = spreading[item.key];
      let x = slot.x;
      let y = slot.y;
      let dw = slot.dw;
      let dh = slot.dh;
      if (sp) {
        const p = easeOutCubic((now - sp.t0) / 360);
        const fromDw = sp.fromDw || focusSz.dw;
        const fromDh = sp.fromDh || focusSz.dh;
        const fromX = sp.fromX;
        const fromY = sp.fromY;
        x = fromX + (slot.x - fromX) * p;
        y = fromY + (slot.y - fromY) * p;
        // 从中央 1.5 倍收到收纳 1 倍
        dw = fromDw + (slot.dw - fromDw) * p;
        dh = fromDh + (slot.dh - fromDh) * p;
        if (p >= 1) sp.done = true;
      }
      T.drawFace(ctx, item.t, x, y, dw, dh, {});
    }
  }

  drawSideTiles(sides.left, leftTiles);
  drawSideTiles(sides.right, rightTiles);
  anim.spread = (anim.spread || []).filter((s) => !s.done && now - s.t0 < 420);

  // 最新出牌：飞入正中（1.5 倍），待下家出牌后再散向对应左右收纳区
  if (focusKey && anim.focusTile != null) {
    const born = anim.focusBorn || now;
    const p = easeOutCubic((now - born) / 280);
    const centerX = sides.mid.cx - focusSz.dw / 2;
    const centerY = sides.mid.cy - focusSz.dh / 2;
    const fromX = anim.focusFromX != null ? anim.focusFromX : centerX;
    const fromY = anim.focusFromY != null ? anim.focusFromY : centerY;
    const x = fromX + (centerX - fromX) * p;
    const y = fromY + (centerY - fromY) * p;
    const pulse = p >= 1 ? 1 + 0.03 * Math.sin(now / 220) : 0.92 + 0.1 * p;
    const sw = focusSz.dw * pulse;
    const sh = focusSz.dh * pulse;
    fillRound(
      x + (focusSz.dw - sw) / 2 - 3,
      y + (focusSz.dh - sh) / 2 - 3,
      sw + 6,
      sh + 6,
      6,
      "rgba(232,184,75,.28)"
    );
    T.drawFace(
      ctx,
      anim.focusTile,
      x + (focusSz.dw - sw) / 2,
      y + (focusSz.dh - sh) / 2,
      sw,
      sh,
      {}
    );
  }
}

/**
 * 副露：限定在 box 内；组内横排。
 * opts.stack=true 时每组独占一行（左右家用，避免挤在一行被挡）。
 */
function drawMelds(melds, box, opts) {
  if (!melds || !melds.length || !box) return { rows: 0, h: 0 };
  const stack = !!(opts && opts.stack);
  const maxW = Math.max(8, box.w);
  const maxH = Math.max(8, box.h);
  const groups = [];
  for (let i = 0; i < melds.length; i++) {
    const show = visibleMeldTiles(melds[i]);
    if (show && show.length) groups.push(show);
  }
  if (!groups.length) return { rows: 0, h: 0 };

  let mw = Math.min(L.meldW, Math.max(11, Math.floor(maxW / (stack ? 3.6 : 4.2))));
  let mh = Math.round(mw * (27 / 19));
  const groupGap = 5;
  const rowGap = stack ? 4 : 3;
  const tileOverlap = 0.82;

  function groupWidth(n, tw) {
    return tw * tileOverlap * Math.max(0, n - 1) + tw;
  }

  function measure(tw, th) {
    let rows = 0;
    let rowW = 0;
    let ok = true;
    for (let g = 0; g < groups.length; g++) {
      const gw = groupWidth(groups[g].length, tw);
      if (gw > maxW + 0.5) ok = false;
      if (stack || rowW <= 0 || rowW + groupGap + gw > maxW) {
        rows += 1;
        rowW = gw;
      } else {
        rowW += groupGap + gw;
      }
    }
    const totalH = rows * th + Math.max(0, rows - 1) * rowGap;
    return { rows, totalH, ok: ok && totalH <= maxH + 0.5 };
  }

  for (let guard = 0; guard < 8; guard++) {
    const m = measure(mw, mh);
    if (m.ok) break;
    mw = Math.max(8, Math.floor(mw * 0.88));
    mh = Math.round(mw * (27 / 19));
  }

  let x = box.x;
  let y = box.y;
  let rowW = 0;
  let rows = 0;
  let usedH = 0;
  for (let g = 0; g < groups.length; g++) {
    const tiles = groups[g];
    let gw = groupWidth(tiles.length, mw);
    let drawW = mw;
    let drawH = mh;
    let step = mw * tileOverlap;
    if (gw > maxW) {
      const sc = maxW / gw;
      drawW = Math.max(7, mw * sc);
      drawH = Math.max(10, mh * sc);
      step = drawW * tileOverlap;
      gw = maxW;
    }
    const needNewRow = stack || rowW <= 0 || rowW + groupGap + gw > maxW;
    if (needNewRow) {
      if (rows > 0) {
        x = box.x;
        y += mh + rowGap;
      }
      rowW = 0;
      rows += 1;
    }
    if (y + drawH > box.y + maxH + 0.5) break;

    const rowStartX = stack ? box.x + Math.max(0, (maxW - gw) / 2) : x;
    for (let j = 0; j < tiles.length; j++) {
      const tx = rowStartX + j * step;
      if (tx + drawW > box.x + maxW + 0.5) break;
      T.drawFace(ctx, tiles[j], tx, y, drawW, drawH, {});
    }
    if (stack) {
      rowW = gw;
      usedH = y + drawH - box.y;
    } else {
      x = rowStartX + gw + groupGap;
      rowW += (rowW > 0 ? groupGap : 0) + gw;
      usedH = y + drawH - box.y;
    }
  }
  return { rows, h: Math.min(maxH, Math.max(usedH, rows > 0 ? mh : 0)) };
}

function drawSeatHandTiles(g, abs, relSeat, area, horizontal) {
  if (!area || area.h < 8 || area.w < 8) return;
  const showdown = getShowdownHand(g, abs);
  let aw = showdown ? Math.max(L.aiW + 4, 16) : L.aiW;
  let ah = showdown ? Math.round(aw * (27 / 19)) : L.aiH;
  if (showdown) {
    let hs = showdown.slice();
    let winTile = null;
    if (g.winner === abs && g.winType !== "draw" && g.winningTile) {
      const wx = hs.indexOf(g.winningTile);
      if (wx >= 0) {
        winTile = g.winningTile;
        hs.splice(wx, 1);
      }
    }
    if (horizontal) {
      // 高度不够时整体缩小，保证整排落在区域内（不被中央桌面盖住）
      if (ah > area.h) {
        ah = Math.max(10, area.h);
        aw = Math.max(8, Math.round(ah * (19 / 27)));
      }
      const gap = 2;
      let total = hs.length * (aw + gap) + (winTile ? aw + 10 : 0) - (hs.length ? gap : 0);
      if (total > area.w && hs.length) {
        const sc = area.w / total;
        aw = Math.max(8, aw * sc);
        ah = Math.max(10, ah * sc);
        total = hs.length * (aw + gap) + (winTile ? aw + 10 : 0) - gap;
      }
      let x = area.x + Math.max(0, (area.w - total) / 2);
      const y = area.y + Math.max(0, Math.min(2, area.h - ah));
      for (let i = 0; i < hs.length; i++) {
        T.drawFace(ctx, hs[i], x, y, aw, ah, {});
        x += aw + gap;
      }
      if (winTile) {
        x += 6;
        ctx.fillStyle = "#e8b84b";
        ctx.font = "10px sans-serif";
        ctx.textAlign = "center";
        ctx.fillText("胡", x + aw / 2, Math.max(area.y + 8, y - 4));
        T.drawFace(ctx, winTile, x, y, aw, ah, { lz: true });
      }
    } else {
      const step0 = aw + 2;
      const avail = Math.max(1, area.h - 4);
      const need = hs.length * step0 + (winTile ? step0 + 6 : 0);
      if (need > avail && hs.length) {
        const sc = avail / need;
        aw = Math.max(8, aw * sc);
        ah = Math.max(10, Math.round(aw * (27 / 19)));
      }
      const step = aw + 2;
      let y = area.y + 2;
      const x = area.x + (area.w - ah) / 2;
      const maxY = area.y + area.h - aw;
      for (let i = 0; i < hs.length; i++) {
        if (y > maxY) break;
        T.drawFace(ctx, hs[i], x, y, ah, aw, {});
        y += step;
      }
      if (winTile && y <= maxY) {
        y += 4;
        if (y <= maxY) T.drawFace(ctx, winTile, x, y, ah, aw, { lz: true });
      }
    }
    return;
  }
  const cnt = handCountOf(g, abs);
  if (horizontal) {
    if (ah > area.h) {
      ah = Math.max(10, area.h);
      aw = Math.max(8, Math.round(ah * (19 / 27)));
    }
    const n = Math.min(cnt, 14);
    const gap = 2;
    let total = n * (aw + gap) - (n ? gap : 0);
    if (total > area.w && n) {
      const sc = area.w / total;
      aw = Math.max(8, aw * sc);
      ah = Math.max(10, ah * sc);
      total = n * (aw + gap) - gap;
    }
    let x = area.x + Math.max(0, (area.w - total) / 2);
    const y = area.y + Math.max(0, Math.min(2, area.h - ah));
    for (let i = 0; i < n; i++) {
      T.drawBack(ctx, x, y, aw, ah, 0);
      x += aw + gap;
    }
  } else {
    const n = Math.min(cnt, 14);
    let step = aw + 2;
    const topPad = 4;
    const avail = Math.max(1, area.h - topPad);
    if (n * step > avail && n) {
      step = Math.max(aw * 0.7, avail / n);
      aw = Math.max(8, step - 2);
      ah = Math.max(10, Math.round(aw * (27 / 19)));
    }
    let y = area.y + topPad;
    const x = area.x + (area.w - ah) / 2;
    const maxY = area.y + area.h - aw;
    for (let i = 0; i < n; i++) {
      if (y > maxY) break;
      T.drawBack(ctx, x, y, ah, aw, 0);
      y += step;
    }
  }
}

function countMeldGroups(melds) {
  if (!melds || !melds.length) return 0;
  let n = 0;
  for (let i = 0; i < melds.length; i++) {
    const show = visibleMeldTiles(melds[i]);
    if (show && show.length) n += 1;
  }
  return n;
}

function drawAiHands(g) {
  const top = L.areas.top;
  const right = L.areas.right;
  const left = L.areas.left;
  const center = L.areas.center;
  const bottom = L.areas.bottom;
  const absT = mapAbs(2);
  const absR = mapAbs(1);
  const absL = mapAbs(3);

  // 对家：标签 → 副露（可换行）→ 手牌；全部限制在 top 区内，避免伸进中央牌河
  const topLabelH = 22;
  const topMelds = (g.melds && g.melds[absT]) || [];
  const topMeldBudget = Math.max(
    L.meldH,
    Math.min(L.meldH * 3 + 12, Math.floor(top.h * 0.48))
  );
  const topMeld = drawMelds(topMelds, {
    x: top.x + 8,
    y: top.y + topLabelH,
    w: top.w - 16,
    h: topMeldBudget
  });
  const topHandY = top.y + topLabelH + (topMeld.h || 0) + (topMeld.h ? 3 : 0);
  drawSeatHandTiles(g, absT, 2, {
    x: top.x + 4,
    y: topHandY,
    w: top.w - 8,
    h: Math.max(12, top.y + top.h - topHandY - 2)
  }, true);
  drawSeatBadge(g, 2, top.x + top.w / 2, top.y + 12, "center");

  // 左右家副露：落在中央带侧栏内，每组一行；手牌区让出副露高度
  function drawSideSeat(abs, area, align) {
    const melds = (g.melds && g.melds[abs]) || [];
    const groups = countMeldGroups(melds);
    const rowH = L.meldH + 4;
    const sideMeldH = groups
      ? Math.min(
        Math.max(rowH * groups + 6, L.meldH + 8),
        Math.max(L.meldH + 8, Math.floor(center.h * 0.7))
      )
      : 0;
    // 副露贴中央带底边之上，避免与自家底栏重叠被挡
    const meldBottom = Math.min(area.y + area.h - 8, bottom.y - 6);
    const meldTop = Math.max(center.y + 8, meldBottom - sideMeldH);
    const handBottom = groups ? meldTop - 4 : Math.min(area.y + area.h - 8, bottom.y - 4);
    const handTop = area.y + 28;
    drawSeatHandTiles(g, abs, align === "right" ? 1 : 3, {
      x: area.x,
      y: handTop,
      w: area.w,
      h: Math.max(20, handBottom - handTop)
    }, false);
    if (groups) {
      drawMelds(melds, {
        x: area.x + 3,
        y: meldTop,
        w: area.w - 6,
        h: Math.max(8, meldBottom - meldTop)
      }, { stack: true });
    }
    const lx = align === "right" ? area.x + area.w - 4 : area.x + 4;
    drawSeatBadge(g, align === "right" ? 1 : 3, lx, area.y + 16, align);
  }

  drawSideSeat(absR, right, "right");
  drawSideSeat(absL, left, "left");
}

function drawSelfHand(g, btns) {
  const bottom = L.areas.bottom;
  drawSeatBadge(g, 0, bottom.x + bottom.w / 2, bottom.y + 14, "center");

  let hand = Array.isArray(g.hand) ? g.hand.slice() : [];
  let winTile = null;
  if (g.phase === "ended" && g.winner === state.seat && g.winType !== "draw" && g.winningTile) {
    const wx = hand.lastIndexOf(g.winningTile);
    if (wx >= 0) {
      winTile = g.winningTile;
      hand.splice(wx, 1);
    }
  }
  const n = hand.length + (winTile ? 1 : 0);
  const tw = Math.min(L.handTileW, Math.floor((bottom.w - 20) / Math.max(n, 1)));
  const th = Math.round(tw * (27 / 19));
  const totalW = n * tw + (winTile ? 8 : 0);
  let hx = bottom.x + (bottom.w - totalW) / 2;
  const hy = bottom.y + bottom.h - th - 8;

  // 自家副露：标签下、手牌上，限定宽度内多行
  const selfMelds = (g.melds && g.melds[mapAbs(0)]) || [];
  const meldTop = bottom.y + 26;
  const meldBottom = Math.max(meldTop + L.meldH, hy - 6);
  drawMelds(selfMelds, {
    x: bottom.x + 8,
    y: meldTop,
    w: bottom.w - 16,
    h: Math.max(8, meldBottom - meldTop)
  });

  for (let i = 0; i < hand.length; i++) {
    const selected = state.se === i;
    const isNew = state.newDrawIdx === i && g.phase === "playing";
    const y = hy - (selected ? 14 : 0);
    T.drawFace(ctx, hand[i], hx, y, tw - 2, th, { selected, lz: isNew });
    addBtn(btns, "tile:" + i, "", hx, y, tw - 2, th, true);
    hx += tw;
  }
  if (winTile) {
    hx += 8;
    ctx.fillStyle = "#e8b84b";
    ctx.font = "11px sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("胡牌", hx + (tw - 2) / 2, hy - 8);
    T.drawFace(ctx, winTile, hx, hy, tw - 2, th, { lz: true });
  }
}

function paintActionBar() {
  const a = L.areas.actions;
  const bar = ctx.createLinearGradient(0, a.y, 0, a.y + a.h);
  bar.addColorStop(0, "rgba(16,28,20,.94)");
  bar.addColorStop(1, "rgba(5,12,8,.98)");
  ctx.fillStyle = bar;
  ctx.fillRect(a.x, a.y, a.w, a.h);
  ctx.strokeStyle = "rgba(232,184,75,.22)";
  ctx.beginPath();
  ctx.moveTo(0, a.y + 0.5);
  ctx.lineTo(W, a.y + 0.5);
  ctx.stroke();
  // 微弱分区线：左操作 / 中主按钮 / 右工具
  ctx.strokeStyle = "rgba(255,255,255,.05)";
  ctx.beginPath();
  ctx.moveTo(W * 0.28, a.y + 10);
  ctx.lineTo(W * 0.28, a.y + a.h - 10);
  ctx.moveTo(W * 0.72, a.y + 10);
  ctx.lineTo(W * 0.72, a.y + a.h - 10);
  ctx.stroke();
}

function drawActions(g, btns) {
  paintActionBar();
  const a = L.areas.actions;
  const hold = !!state.openingHold;
  const acts = hold || Dice.lock ? [] : ((g && g.availableActions) || []);
  const can = (k) => acts.indexOf(k) >= 0;
  const lobbyReady = !hold && !!(g && g.phase === "lobby" && state.roomId);
  const bh = Math.min(44, a.h - 12);
  const by = a.y + (a.h - bh) / 2;
  const bw = Math.max(56, Math.min(70, Math.round(W / 11)));
  const gap = 8;
  let x = 14;

  // 左：胡碰杠过
  const leftActs = [
    ["hu", "胡", can("hu"), "danger"],
    ["peng", "碰", can("peng"), "warn"],
    ["gang", "杠", can("gang"), "gang"],
    ["pass", "过", can("pass"), "mute"]
  ];
  for (let i = 0; i < leftActs.length; i++) {
    const d = leftActs[i];
    if (!d[2]) continue;
    addBtn(btns, d[0], d[1], x, by, bw, bh, true, d[3]);
    draw3DButton(btns[btns.length - 1]);
    x += bw + gap;
  }

  // 中：开局（大厅）或出牌（对局）——与房间/余牌同一底栏
  if (lobbyReady) {
    const dw = Math.max(120, bw + 36);
    const dx = (W - dw) / 2;
    addBtn(btns, "start", "开 局", dx, by, dw, bh, true, "warn");
    draw3DButton(btns[btns.length - 1]);
  } else if (can("discard")) {
    const dw = Math.max(110, bw + 28);
    const dx = (W - dw) / 2;
    addBtn(btns, "discard", "出 牌", dx, by, dw, bh, true, "primary");
    draw3DButton(btns[btns.length - 1]);
  }

  // 右：房间 + 余牌
  const sideW = Math.max(62, bw);
  addBtn(btns, "lobby", "房间", W - sideW * 2 - gap - 14, by, sideW, bh, true, "ghost");
  draw3DButton(btns[btns.length - 1]);
  addBtn(btns, "hint", "余牌", W - sideW - 14, by, sideW, bh, true, "ghost");
  draw3DButton(btns[btns.length - 1]);
}


function drawHintModal(g, btns) {
  if (!state.showHint || !g) return;
  const data = buildHintRows(g);
  ctx.fillStyle = "rgba(0,0,0,.62)";
  ctx.fillRect(0, 0, W, H);
  const pw = Math.min(520, W - 24);
  const ph = Math.min(H - 24, 360);
  const px = (W - pw) / 2;
  const py = (H - ph) / 2;
  fillRound(px + 3, py + 5, pw, ph, 16, "rgba(0,0,0,.35)");
  fillRound(px, py, pw, ph, 16, "rgba(16,34,24,.97)", "rgba(232,184,75,.42)", 1.5);
  ctx.fillStyle = "#ffe7a8";
  ctx.font = "bold 20px sans-serif";
  ctx.textAlign = "center";
  ctx.fillText("牌剩余量", px + pw / 2, py + 26);
  ctx.fillStyle = "#8fc9a8";
  ctx.font = "11px sans-serif";
  ctx.fillText("手牌 / 弃牌 / 明牌 / 牌尾已扣除 · 上滑可滚动", px + pw / 2, py + 46);
  addBtn(btns, "closeHint", "关闭", px + pw - 70, py + 10, 56, 28, true, "ghost");
  draw3DButton(btns[btns.length - 1]);

  const gridX = px + 14;
  const gridY = py + 58;
  const gridW = pw - 28;
  const gridH = ph - 70 - (data.dead.length ? 70 : 0);
  const cellW = 56;
  const cellH = 78;
  const cols = Math.max(4, Math.floor(gridW / cellW));
  const maxScroll = Math.max(0, Math.ceil(data.rows.length / cols) * cellH - gridH);
  if (state.hintScroll > maxScroll) state.hintScroll = maxScroll;
  if (state.hintScroll < 0) state.hintScroll = 0;

  ctx.save();
  ctx.beginPath();
  ctx.rect(gridX, gridY, gridW, gridH);
  ctx.clip();
  for (let i = 0; i < data.rows.length; i++) {
    const r = data.rows[i];
    const col = i % cols;
    const row = Math.floor(i / cols);
    const x = gridX + col * cellW + 4;
    const y = gridY + row * cellH - state.hintScroll;
    if (y + cellH < gridY || y > gridY + gridH) continue;
    T.drawFace(ctx, r.tile, x + 8, y, 28, 38, { lz: r.lz });
    ctx.fillStyle = "#f0e0c0";
    ctx.font = "11px sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(dp(r.tile), x + 22, y + 48);
    ctx.fillStyle = "#ffd27a";
    ctx.fillText("余" + r.left, x + 22, y + 62);
  }
  ctx.restore();

  if (data.dead.length) {
    const dy = py + ph - 62;
    ctx.fillStyle = "#e8b84b";
    ctx.font = "12px sans-serif";
    ctx.textAlign = "left";
    ctx.fillText("牌尾翻出区（" + data.dead.length + "）", gridX, dy);
    let dx = gridX;
    for (let i = 0; i < Math.min(data.dead.length, 12); i++) {
      T.drawFace(ctx, data.dead[i], dx, dy + 8, 22, 30, { lz: g.laizi && data.dead[i] === g.laizi });
      dx += 24;
    }
  }
  // scroll hit area
  addBtn(btns, "hintPanel", "", gridX, gridY, gridW, gridH, true);
}

function drawEndOverlay(g, btns) {
  if (!g || g.phase !== "ended") return;
  if (state.endModalDismissed) {
    addBtn(btns, "start", "再来一局", W / 2 - 70, H - L.actH - 56, 140, 40, true, "primary");
    draw3DButton(btns[btns.length - 1]);
    return;
  }
  ctx.fillStyle = "rgba(0,0,0,.62)";
  ctx.fillRect(0, 0, W, H);
  const ew = 360, eh = 268;
  const ex = W / 2 - ew / 2, ey = H / 2 - eh / 2;
  fillRound(ex + 3, ey + 5, ew, eh, 18, "rgba(0,0,0,.35)");
  const eg = ctx.createLinearGradient(ex, ey, ex, ey + eh);
  eg.addColorStop(0, "#244a32");
  eg.addColorStop(1, "#102418");
  fillRound(ex, ey, ew, eh, 18, eg, "rgba(232,184,75,.5)", 1.5);
  ctx.fillStyle = "#ffe7a8";
  ctx.font = "bold 26px sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  let title = "本局结束";
  if (g.winType === "draw") title = "流局";
  else if (g.winner === state.seat) title = "你胡了";
  else if (g.winner != null) title = displaySeatName(g.winner) + " 胡了";
  ctx.fillText(title, W / 2, ey + 48);
  ctx.font = "14px sans-serif";
  ctx.fillStyle = "#d2c4a4";
  let sub = g.gangFlower ? "杠上开花" : (g.winType === "self" ? "自摸" : (g.winType === "draw" ? "牌墙摸完" : "点炮"));
  ctx.fillText(sub, W / 2, ey + 78);
  if (g.winningTile && g.winType !== "draw") {
    T.drawFace(ctx, g.winningTile, W / 2 - 16, ey + 96, 32, 44, { lz: true });
  }
  if (Array.isArray(g.chipDeltaThisRound)) {
    const parts = [];
    for (let i = 0; i < 4; i++) {
      const p = g.players && g.players[i];
      if (!p) continue;
      parts.push(displaySeatName(i) + " " + fmtChipDelta(g.chipDeltaThisRound[i]));
    }
    ctx.fillStyle = "#ffd27a";
    ctx.font = "12px sans-serif";
    ctx.fillText(parts.join(" · "), W / 2, ey + 160);
  }
  addBtn(btns, "start", "再来一局", W / 2 - 72, ey + 180, 144, 42, true, "primary");
  draw3DButton(btns[btns.length - 1]);
  addBtn(btns, "closeEnd", "关闭看摊牌", W / 2 - 64, ey + 230, 128, 30, true, "ghost");
  draw3DButton(btns[btns.length - 1]);
}

function drawRoomPanel(btns, asOverlay) {
  if (asOverlay) {
    ctx.fillStyle = "rgba(0,0,0,.62)";
    ctx.fillRect(0, 0, W, H);
    addBtn(btns, "closeRoom", "", 0, 0, W, H, true);
  }
  const pw = Math.min(440, W - 36);
  const ph = Math.min(396, H - 24);
  const px = (W - pw) / 2;
  const py = (H - ph) / 2;
  // card depth
  fillRound(px + 3, py + 5, pw, ph, 18, "rgba(0,0,0,.35)");
  const card = ctx.createLinearGradient(px, py, px, py + ph);
  card.addColorStop(0, "#1c3f2a");
  card.addColorStop(0.55, "#123224");
  card.addColorStop(1, "#0c2418");
  fillRound(px, py, pw, ph, 18, card, "rgba(232,184,75,.42)", 1.5);
  fillRound(px + 8, py + 8, pw - 16, ph - 16, 14, null, "rgba(255,255,255,.06)", 1);
  addBtn(btns, "roomPanel", "", px, py, pw, ph, true);

  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = "#ffe7a8";
  ctx.font = "bold 24px sans-serif";
  ctx.fillText("若风休闲", px + pw / 2, py + 28);
  ctx.fillStyle = "rgba(232,184,75,.9)";
  ctx.font = "12px sans-serif";
  ctx.fillText("房间准备", px + pw / 2, py + 50);
  ctx.fillStyle = "#8fc9a8";
  ctx.font = "11px sans-serif";
  ctx.fillText("创建或加入后，可与网页版进入同一房间联机", px + pw / 2, py + 68);

  function field(label, value, x, y, w, h, id) {
    fillRound(x, y, w, h, 10, "rgba(0,0,0,.32)", "rgba(232,184,75,.18)", 1);
    ctx.textAlign = "left";
    ctx.fillStyle = "#8fc9a8";
    ctx.font = "11px sans-serif";
    ctx.fillText(label, x + 12, y + 14);
    ctx.fillStyle = "#f7ecd4";
    ctx.font = "bold 16px sans-serif";
    ctx.fillText(value || "点击输入", x + 12, y + 36);
    addBtn(btns, id, "", x, y, w, h, true);
  }

  const fw = pw - 48;
  field("昵称", state.name, px + 24, py + 86, fw, 50, "editName");
  field("房间号", state.roomInput, px + 24, py + 146, fw, 50, "editRoom");

  const half = (fw - 10) / 2;
  addBtn(btns, "toggleAi", state.aiFill ? "AI补位：开" : "AI补位：关", px + 24, py + 208, half, 42, true, state.aiFill ? "primary" : "mute");
  draw3DButton(btns[btns.length - 1]);
  addBtn(btns, "toggleVoice", Voice.enabled ? "语音播报：开" : "语音播报：关", px + 24 + half + 10, py + 208, half, 42, true, Voice.enabled ? "primary" : "mute");
  draw3DButton(btns[btns.length - 1]);

  const bw = Math.min(88, (fw - 24) / 4);
  const gap = 8;
  const total = bw * 4 + gap * 3;
  let bx = px + (pw - total) / 2;
  const by = py + 266;
  const defs = [
    ["create", "创建", "primary"],
    ["join", "加入", "primary"],
    ["start", "开局", "warn"],
    ["copy", "复制房号", "ghost"]
  ];
  for (let i = 0; i < defs.length; i++) {
    addBtn(btns, defs[i][0], defs[i][1], bx, by, bw, 40, true, defs[i][2]);
    draw3DButton(btns[btns.length - 1]);
    bx += bw + gap;
  }

  addBtn(btns, "closeRoom", state.game ? "关闭" : "进入牌桌", px + (pw - 128) / 2, py + ph - 56, 128, 36, true, "ghost");
  draw3DButton(btns[btns.length - 1]);

  ctx.fillStyle = "#7fbf9a";
  ctx.font = "12px sans-serif";
  ctx.textAlign = "center";
  ctx.fillText(state.conn + (state.roomId ? ("  ·  房间 " + state.roomId) : ""), px + pw / 2, py + ph - 16);
}

/** 续局确认弹窗：与房间准备面板分离 */
function drawResumeModal(btns) {
  if (!state.showResumeModal || !state.pendingSession) return;
  const room = String(state.pendingSession.roomId || "");
  ctx.fillStyle = "rgba(0,0,0,.66)";
  ctx.fillRect(0, 0, W, H);
  // 遮罩不响应穿透到下层房间面板
  addBtn(btns, "resumeBackdrop", "", 0, 0, W, H, true);

  const pw = Math.min(360, W - 48);
  const ph = 220;
  const px = (W - pw) / 2;
  const py = (H - ph) / 2;
  fillRound(px + 3, py + 5, pw, ph, 18, "rgba(0,0,0,.4)");
  const card = ctx.createLinearGradient(px, py, px, py + ph);
  card.addColorStop(0, "#2a4f36");
  card.addColorStop(1, "#12281c");
  fillRound(px, py, pw, ph, 18, card, "rgba(232,184,75,.55)", 1.6);
  addBtn(btns, "resumePanel", "", px, py, pw, ph, true);

  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = "#ffe7a8";
  ctx.font = "bold 20px sans-serif";
  ctx.fillText("继续上次对局？", px + pw / 2, py + 40);
  ctx.fillStyle = "#d8c8a8";
  ctx.font = "13px sans-serif";
  ctx.fillText("检测到未结束的房间", px + pw / 2, py + 72);
  fillRound(px + 36, py + 92, pw - 72, 36, 10, "rgba(0,0,0,.28)", "rgba(232,184,75,.3)", 1);
  ctx.fillStyle = "#ffd27a";
  ctx.font = "bold 18px sans-serif";
  ctx.fillText(room || "--", px + pw / 2, py + 110);

  const bw = (pw - 56) / 2;
  addBtn(btns, "continueSession", "继续上局", px + 20, py + ph - 58, bw, 40, true, "warn");
  draw3DButton(btns[btns.length - 1]);
  addBtn(btns, "discardSession", "离开上次", px + 20 + bw + 16, py + ph - 58, bw, 40, true, "mute");
  draw3DButton(btns[btns.length - 1]);
}

function drawLobby() {
  const btns = [];
  drawBackground();
  // soft brand glow behind panel
  const glow = ctx.createRadialGradient(W / 2, H * 0.45, 20, W / 2, H * 0.5, Math.max(W, H) * 0.35);
  glow.addColorStop(0, "rgba(232,184,75,.12)");
  glow.addColorStop(1, "rgba(232,184,75,0)");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, H);
  // 续局弹窗打开时，底层只保留氛围，不画拥挤的房间面板
  if (state.showResumeModal) {
    ctx.fillStyle = "#ffe7a8";
    ctx.font = "bold 28px sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("若风休闲", W / 2, H * 0.28);
    drawResumeModal(btns);
  } else {
    drawRoomPanel(btns, false);
  }
  state.buttons = btns;
}

function drawTable() {
  const raw = state.game;
  const g = viewGame(raw);
  const btns = [];
  drawBackground();
  drawTableFrame();
  drawTopbar(g);
  if (!g) {
    state.buttons = btns;
    return;
  }
  if (!Dice.lock) {
    // 先牌河后座位，避免对家/侧家牌面被中央桌面盖住
    drawDiscardPool(g);
    drawAiHands(g);
    drawSelfHand(g, btns);
  }
  // 掷骰仪式中不在桌面再画提示文案；底栏在非 lock 时统一绘制
  if (!Dice.lock) drawActions(g, btns);
  drawEndOverlay(raw, btns);
  drawHintModal(raw, btns);
  if (state.showRoom && !Dice.lock && !state.showResumeModal) drawRoomPanel(btns, true);
  if (state.showResumeModal) drawResumeModal(btns);
  Dice.draw(ctx, W, H);
  state.buttons = btns;
}

function drawToast() {
  if (!state.toast || Date.now() >= state.toastUntil) return;
  // 提示弹框落在顶部栏内，避免挡到牌面
  const barH = (L && L.topbarH) || 44;
  const th = Math.min(30, barH - 8);
  ctx.font = "bold 13px sans-serif";
  const text = String(state.toast);
  const textW = ctx.measureText(text).width;
  const tw = Math.min(W * 0.56, Math.max(120, textW + 28));
  const tx = (W - tw) / 2;
  const ty = Math.max(4, (barH - th) / 2);
  fillRound(tx, ty + 1, tw, th, th / 2, "rgba(0,0,0,.35)");
  fillRound(tx, ty, tw, th, th / 2, "rgba(18,28,20,.94)", "rgba(232,184,75,.45)", 1);
  ctx.fillStyle = "#fff6e0";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(text, W / 2, ty + th / 2);
}

function render() {
  if (Dice.lock) updateTurnInfo(state.game);
  if (!state.game) drawLobby();
  else drawTable();
  drawToast();
}

function openKeyboard(field) {
  state.editing = field;
  const def = field === "name" ? state.name : state.roomInput;
  wx.showKeyboard({
    defaultValue: def || "",
    maxLength: field === "name" ? 12 : 8,
    multiple: false,
    confirmHold: false,
    confirmType: "done"
  });
}

wx.onKeyboardInput((res) => {
  const v = (res && res.value) || "";
  if (state.editing === "name") state.name = v.slice(0, 12);
  if (state.editing === "room") state.roomInput = v.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8);
});
wx.onKeyboardConfirm(() => { wx.hideKeyboard(); state.editing = null; });
wx.onKeyboardComplete(() => { state.editing = null; });

function onAction(id) {
  if (id === "editName") return openKeyboard("name");
  if (id === "editRoom") return openKeyboard("room");
  if (id === "toggleAi") { state.aiFill = !state.aiFill; return; }
  if (id === "toggleVoice") {
    Voice.setEnabled(!Voice.enabled);
    toast(Voice.enabled ? "语音播报已开" : "语音播报已关");
    return;
  }
  if (id === "copy") {
    const r = state.roomId || state.roomInput;
    if (!r) return toast("暂无房间号");
    if (wx.setClipboardData) {
      wx.setClipboardData({ data: String(r), success: () => toast("已复制 " + r) });
    } else toast(String(r));
    return;
  }
  if (id === "continueSession") {
    continuePendingSession();
    return;
  }
  if (id === "discardSession") {
    discardPendingSession();
    return;
  }
  if (id === "resumeBackdrop" || id === "resumePanel") return;
  if (id === "create") {
    // 创建前清旧局，保留昵称；房间号由服务端回填
    resetToLobby({ clearRoomInput: true, clearSession: true });
    net.send("createRoom", Object.assign({ name: state.name || "玩家" }, aiConfig()));
    return;
  }
  if (id === "join") {
    const room = (state.roomInput || "").toUpperCase().trim();
    if (!room) return toast("请先填写房间号");
    resetToLobby({ clearRoomInput: false, clearSession: true });
    state.roomInput = room;
    net.send("joinRoom", { name: state.name || "玩家", roomId: room });
    return;
  }
  if (id === "start") {
    state.showRoom = false;
    net.send("startGame", aiConfig());
    return;
  }
  if (id === "lobby") {
    state.showRoom = true;
    state.showHint = false;
    return;
  }
  if (id === "closeRoom") {
    state.showRoom = false;
    if (!state.game) {
      if (!state.roomId) toast("请先创建或加入房间");
      else toast("正在进入房间…");
    }
    return;
  }
  if (id === "roomPanel") return;
  if (id === "hint") { state.showHint = true; state.showRoom = false; state.hintScroll = 0; return; }
  if (id === "closeHint") { state.showHint = false; return; }
  if (id === "hintPanel") return;
  if (id === "closeEnd") { state.endModalDismissed = true; return; }
  if (id.indexOf("tile:") === 0) {
    const idx = parseInt(id.slice(5), 10);
    state.se = state.se === idx ? -1 : idx;
    return;
  }
  if (id === "discard") {
    if (state.se < 0) return toast("请先选一张牌");
    const acts = (state.game && state.game.availableActions) || [];
    if (acts.indexOf("discard") < 0) return toast("当前不能出牌");
    net.send("actionDiscard", { index: state.se });
    state.se = -1;
    return;
  }
  if (id === "hu") return net.send("actionHu", {});
  if (id === "peng") return net.send("actionPeng", {});
  if (id === "pass") return net.send("actionPass", {});
  if (id === "gang") {
    if (state.se >= 0) return net.send("actionGang", { index: state.se });
    return net.send("actionGang", {});
  }
}

function touchXY(t) {
  return {
    x: t.clientX != null ? t.clientX : t.x,
    y: t.clientY != null ? t.clientY : t.y
  };
}

wx.onTouchStart((e) => {
  Voice.unlock();
  const t = e.touches && e.touches[0];
  if (!t) return;
  const p = touchXY(t);
  state.swipe = { x: p.x, y: p.y, maxDy: 0, id: null };
  const b = hitButtons(p.x, p.y);
  if (b && b.id && b.id.indexOf("tile:") === 0) {
    state.swipe.id = b.id;
    onAction(b.id);
    return;
  }
  if (b && b.enabled !== false) onAction(b.id);
});

wx.onTouchMove((e) => {
  const t = e.touches && e.touches[0];
  if (!t || !state.swipe) return;
  const p = touchXY(t);
  const dy = state.swipe.y - p.y;
  if (dy > state.swipe.maxDy) state.swipe.maxDy = dy;
  if (state.showHint && state.swipe) {
    const b = hitButtons(state.swipe.x, state.swipe.y);
    if (b && b.id === "hintPanel") {
      const last = state._lastHintY != null ? state._lastHintY : p.y;
      state.hintScroll += (last - p.y);
      state._lastHintY = p.y;
    }
  }
});

wx.onTouchEnd((e) => {
  state._lastHintY = null;
  const s = state.swipe;
  state.swipe = null;
  if (!s || !s.id || s.id.indexOf("tile:") !== 0) return;
  // 上滑出牌（对齐网页）
  if (s.maxDy >= 42) {
    const idx = parseInt(s.id.slice(5), 10);
    state.se = idx;
    onAction("discard");
  }
});

wx.onHide(() => {
  // 对局中切到后台：回来时允许静默重连（熄屏恢复）
  if (state.roomId != null && state.reconnectToken) {
    state.allowSilentReconnect = true;
  }
});

wx.onShow(() => {
  resizeCanvas();
  if (!net.connected) net.connect(true);
  else if (
    state.allowSilentReconnect &&
    state.roomId != null &&
    state.seat != null &&
    state.reconnectToken
  ) {
    net.send("reconnect", {
      roomId: state.roomId,
      seat: state.seat,
      token: state.reconnectToken,
      name: state.name || "玩家"
    });
  }
});

if (wx.onWindowResize) {
  wx.onWindowResize(() => resizeCanvas());
}

function loop() {
  render();
  requestAnimationFrame(loop);
}

T.load((err) => { if (err) toast("牌面加载失败，将显示文字"); });
restore();
net.connect(true);
loop();
