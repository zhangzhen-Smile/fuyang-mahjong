const http = require("http");
const fs = require("fs");
const path = require("path");
const { WebSocketServer } = require("ws");

const PORT = process.env.PORT ? Number(process.env.PORT) : 8080;
const CLAIM_TIMEOUT_MS = 8000;
const AI_ACTION_DELAY_MS = 2000;
const AI_DELAY_MIN_MS = 150;
const AI_DELAY_MAX_MS = 3000;

const AT = [];
(() => {
  const suits = ["wan", "tong", "tiao"];
  for (let s = 0; s < 3; s++) {
    for (let n = 1; n <= 9; n++) AT.push(`${suits[s]}_${n}`);
  }
  for (let i = 1; i <= 7; i++) AT.push(`h_${i}`);
})();

function dk() {
  const d = [];
  for (let i = 0; i < AT.length; i++) for (let j = 0; j < 4; j++) d.push(AT[i]);
  return d;
}

function sh(a) {
  const arr = a.slice();
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const t = arr[i];
    arr[i] = arr[j];
    arr[j] = t;
  }
  return arr;
}

function st(t) {
  return t.split("_")[0];
}
function nm(t) {
  return Number(t.split("_")[1]);
}
function ih(t) {
  return t.charAt(0) === "h";
}
function ky(t) {
  const i = AT.indexOf(t);
  return i >= 0 ? i : 999;
}
function sr(a) {
  return a.slice().sort((x, y) => ky(x) - ky(y));
}
function dp(t) {
  if (ih(t)) return ["东", "南", "西", "北", "中", "发", "白"][nm(t) - 1];
  return `${nm(t)}${{ wan: "万", tong: "筒", tiao: "条" }[st(t)]}`;
}
function gl(t) {
  const i = AT.indexOf(t);
  if (i < 0) return null;
  for (let j = 1; j <= AT.length; j++) {
    const n = AT[(i + j) % AT.length];
    if (!ih(n)) return n;
  }
  return null;
}

function tm(cnt, lz, need) {
  if (need === 0) return true;
  let tot = lz;
  for (const k in cnt) tot += cnt[k];
  if (tot < need * 3) return false;
  const ks = Object.keys(cnt).sort((a, b) => ky(a) - ky(b));
  if (ks.length === 0) return lz >= need * 3;
  const f = ks[0];
  const fc = cnt[f];

  if (fc >= 3) {
    const c = { ...cnt };
    c[f] -= 3;
    if (c[f] === 0) delete c[f];
    if (tm(c, lz, need - 1)) return true;
  }
  if (fc + lz >= 3) {
    const c = { ...cnt };
    delete c[f];
    if (tm(c, lz - (3 - fc), need - 1)) return true;
  }
  if (!ih(f)) {
    const s = st(f);
    const n = nm(f);
    if (n <= 7) {
      const s2 = `${s}_${n + 1}`;
      const s3 = `${s}_${n + 2}`;
      const c2 = cnt[s2] || 0;
      const c3 = cnt[s3] || 0;
      const nl = (c2 > 0 ? 0 : 1) + (c3 > 0 ? 0 : 1);
      if (nl <= lz) {
        const c = { ...cnt };
        c[f] -= 1;
        if (c[f] === 0) delete c[f];
        if (c2 > 0) {
          c[s2] -= 1;
          if (c2 === 0) delete c[s2];
        }
        if (c3 > 0) {
          c[s3] -= 1;
          if (c3 === 0) delete c[s3];
        }
        if (tm(c, lz - nl, need - 1)) return true;
      }
    }
  }
  return false;
}

function iW(tiles, lzType, hasKong) {
  if (!hasKong || !lzType) {
    const cnt = {};
    for (let i = 0; i < tiles.length; i++) cnt[tiles[i]] = (cnt[tiles[i]] || 0) + 1;
    for (let pi = 0; pi < AT.length; pi++) {
      const pt = AT[pi];
      if ((cnt[pt] || 0) >= 2) {
        const c = { ...cnt };
        c[pt] -= 2;
        if (c[pt] === 0) delete c[pt];
        if (tm(c, 0, 4)) return true;
      }
    }
    return false;
  }
  let lzC = 0;
  const nr = [];
  for (let i = 0; i < tiles.length; i++) {
    if (tiles[i] === lzType) lzC++;
    else nr.push(tiles[i]);
  }
  const cnt = {};
  for (let i = 0; i < nr.length; i++) cnt[nr[i]] = (cnt[nr[i]] || 0) + 1;
  for (let pi = 0; pi < AT.length; pi++) {
    const pt = AT[pi];
    let lzF = 0;
    const c = { ...cnt };
    const pv = c[pt] || 0;
    if (pv >= 2) {
      c[pt] -= 2;
      if (c[pt] === 0) delete c[pt];
    } else if (pv === 1 && lzC >= 1) {
      delete c[pt];
      lzF = 1;
    } else if (lzC >= 2) {
      lzF = 2;
    } else {
      continue;
    }
    if (tm(c, lzC - lzF, 4)) return true;
  }
  return false;
}

function iWNeed(tiles, lzType, hasKong, needMelds) {
  if (needMelds < 0) return false;
  if (!hasKong || !lzType) {
    const cnt = {};
    for (let i = 0; i < tiles.length; i++) cnt[tiles[i]] = (cnt[tiles[i]] || 0) + 1;
    for (let pi = 0; pi < AT.length; pi++) {
      const pt = AT[pi];
      if ((cnt[pt] || 0) >= 2) {
        const c = { ...cnt };
        c[pt] -= 2;
        if (c[pt] === 0) delete c[pt];
        if (tm(c, 0, needMelds)) return true;
      }
    }
    return false;
  }
  let lzC = 0;
  const nr = [];
  for (let i = 0; i < tiles.length; i++) {
    if (tiles[i] === lzType) lzC++;
    else nr.push(tiles[i]);
  }
  const cnt = {};
  for (let i = 0; i < nr.length; i++) cnt[nr[i]] = (cnt[nr[i]] || 0) + 1;
  for (let pi = 0; pi < AT.length; pi++) {
    const pt = AT[pi];
    let lzF = 0;
    const c = { ...cnt };
    const pv = c[pt] || 0;
    if (pv >= 2) {
      c[pt] -= 2;
      if (c[pt] === 0) delete c[pt];
    } else if (pv === 1 && lzC >= 1) {
      delete c[pt];
      lzF = 1;
    } else if (lzC >= 2) {
      lzF = 2;
    } else {
      continue;
    }
    if (tm(c, lzC - lzF, needMelds)) return true;
  }
  return false;
}

function countTile(tiles, tileId) {
  let n = 0;
  for (let i = 0; i < tiles.length; i++) if (tiles[i] === tileId) n++;
  return n;
}

function hasKong(melds) {
  for (let i = 0; i < melds.length; i++) if (melds[i].type === "gang") return true;
  return false;
}

function normalizeMeld(m) {
  if (!m || typeof m !== "object") return null;
  return {
    type: m.type === "gang" ? "peng" : m.type,
    tiles: Array.isArray(m.tiles) ? m.tiles.slice(0, 3) : [],
    from: typeof m.from === "number" ? m.from : -1,
  };
}

function canWin(tiles, melds, lzType) {
  const needMelds = 4 - melds.length;
  if (needMelds < 0) return false;
  return iWNeed(tiles, lzType, hasKong(melds), needMelds);
}

function hasHiddenKongCondition(tiles, melds) {
  const cnt = {};
  for (let i = 0; i < tiles.length; i++) cnt[tiles[i]] = (cnt[tiles[i]] || 0) + 1;
  if (Object.keys(cnt).some((k) => cnt[k] >= 4)) return true;
  for (let i = 0; i < melds.length; i++) {
    const m = melds[i];
    if ((m.type !== "peng" && m.type !== "gang") || !m.tiles || !m.tiles.length) continue;
    const t = m.tiles[0];
    if ((cnt[t] || 0) >= 1) return true;
  }
  return false;
}

function evalHu(tiles, melds, lzType) {
  const gangMat = hasKong(melds) || hasHiddenKongCondition(tiles, melds);
  if (lzType && countTile(tiles, lzType) >= 3) {
    if (gangMat) return { win: true, gangFlower: true };
  }
  const kongCond = hasHiddenKongCondition(tiles, melds);
  if (canWin(tiles, melds, lzType)) {
    if (!gangMat) return { win: false, gangFlower: false };
    return { win: true, gangFlower: kongCond };
  }
  const needMelds = 4 - melds.length;
  if (needMelds < 0) return { win: false, gangFlower: false };
  if (kongCond && canWin(tiles, melds, lzType)) return { win: true, gangFlower: true };
  const cnt = {};
  for (let i = 0; i < tiles.length; i++) cnt[tiles[i]] = (cnt[tiles[i]] || 0) + 1;
  const quadTiles = Object.keys(cnt).filter((k) => cnt[k] >= 4);
  for (let i = 0; i < quadTiles.length; i++) {
    const t = quadTiles[i];
    const idx = tiles.indexOf(t);
    if (idx < 0) continue;
    const reduced = tiles.slice(0, idx).concat(tiles.slice(idx + 1));
    if (canWin(reduced, melds, lzType) || iWNeed(reduced, lzType, true, needMelds)) {
      if (!hasKong(melds) && !hasHiddenKongCondition(tiles, melds)) continue;
      return { win: true, gangFlower: true };
    }
  }
  return { win: false, gangFlower: false };
}

function canHuFromDiscard(handTiles, melds, discardTile, lzType) {
  if (!lzType) return false;
  if (discardTile === lzType && countTile(handTiles, lzType) >= 3) return true;
  const gangOk = hasKong(melds) || hasHiddenKongCondition(handTiles, melds);
  if (!gangOk) return false;
  let sameCount = 0;
  for (let i = 0; i < handTiles.length; i++) if (handTiles[i] === discardTile) sameCount++;
  if (sameCount < 2) return false;
  const remaining = handTiles.slice();
  let removed = 0;
  for (let i = remaining.length - 1; i >= 0 && removed < 2; i--) {
    if (remaining[i] === discardTile) {
      remaining.splice(i, 1);
      removed++;
    }
  }
  let lzCount = 0;
  for (let i = 0; i < remaining.length; i++) if (remaining[i] === lzType) lzCount++;
  if (lzCount <= 0) return false;
  const needMelds = 4 - (melds.length + 1);
  // 点炮胡必须使用赖子，不能直接组成牌型
  // 所以需要检查：如果不用赖子，能否组成胡牌牌型
  const cntNoLz = {};
  for (let i = 0; i < remaining.length; i++) {
    if (remaining[i] !== lzType) cntNoLz[remaining[i]] = (cntNoLz[remaining[i]] || 0) + 1;
  }
  let canWinWithoutLz = false;
  for (let pi = 0; pi < AT.length; pi++) {
    const pt = AT[pi];
    const pv = cntNoLz[pt] || 0;
    if (pv >= 2) {
      const c = { ...cntNoLz };
      c[pt] -= 2;
      if (c[pt] === 0) delete c[pt];
      if (tm(c, 0, needMelds)) {
        canWinWithoutLz = true;
        break;
      }
    }
  }
  if (canWinWithoutLz) return false;  // 不用赖子就能胡，不能点炮胡
  return iWNeed(remaining, lzType, true, needMelds);
}

function makeRoomId() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let out = "";
  for (let i = 0; i < 6; i++) out += chars[Math.floor(Math.random() * chars.length)];
  return out;
}

class MahjongRoom {
  constructor(roomId) {
    this.roomId = roomId;
    this.players = [null, null, null, null];
    this.phase = "lobby";
    this.round = 1;
    this.dealer = 0;
    this.current = 0;
    this.wall = [];
    this.flipTile = null;
    this.laizi = null;
    this.tailLockedCount = 0;
    this.hands = [[], [], [], []];
    this.melds = [[], [], [], []];
    this.discards = [[], [], [], []];
    this.lastTile = null;
    this.lastPlayer = -1;
    this.winner = null;
    this.winType = null;
    this.gangFlower = false;
    this.winningTile = null;
    this.lastDrawnSeat = -1;
    this.lastDrawnTile = null;
    this.pendingWinDrawTile = [null, null, null, null];
    this.pendingClaims = null;
    this.claimTimer = null;
    this.events = [];
    this.onUpdate = null;
    this.aiFillEnabled = true;
    this.aiDelayMs = AI_ACTION_DELAY_MS;
  }

  determineLaiziFromTail() {
    this.flipTile = null;
    this.laizi = null;
    this.tailLockedCount = 0;
    const n = this.wall.length;
    if (!n) return;
    const offsets = [];
    for (let i = 1; i <= Math.ceil(n / 2); i++) {
      offsets.push(i * 2);
      offsets.push(i * 2 - 1);
    }
    for (let i = 0; i < offsets.length; i++) {
      const off = offsets[i];
      if (off > n) continue;
      const tile = this.wall[n - off];
      this.tailLockedCount = Math.max(this.tailLockedCount, off);
      if (!ih(tile)) {
        this.flipTile = tile;
        this.laizi = tile;
        return;
      }
    }
  }

  seatOrderFrom(discarder, seat) {
    return (seat - discarder + 4) % 4;
  }

  addEvent(message) {
    this.events.push({ ts: Date.now(), message });
    if (this.events.length > 20) this.events.shift();
  }

  getOpenSeats() {
    const seats = [];
    for (let i = 0; i < 4; i++) if (!this.players[i]) seats.push(i);
    return seats;
  }

  addPlayer(client, name) {
    const seats = this.getOpenSeats();
    if (!seats.length) return null;
    const seat = seats[0];
    this.players[seat] = {
      seat,
      client,
      id: client.id,
      name: (name || `玩家${seat + 1}`).slice(0, 12),
      connected: true,
      isAI: false,
    };
    client.roomId = this.roomId;
    client.seat = seat;
    this.addEvent(`${this.players[seat].name} 加入房间`);
    return seat;
  }

  removePlayer(clientId) {
    for (let i = 0; i < 4; i++) {
      const p = this.players[i];
      if (p && p.id === clientId) {
        p.connected = false;
        p.client = null;
      }
    }
  }

  isFull() {
    return this.players.every((p) => p && (p.connected || p.isAI));
  }

  hasHuman() {
    return this.players.some((p) => p && !p.isAI && p.connected);
  }

  addAiFillers() {
    if (!this.aiFillEnabled) return;
    for (let i = 0; i < 4; i++) {
      if (this.players[i]) continue;
      this.players[i] = {
        seat: i,
        client: null,
        id: `ai-${this.roomId}-${i}`,
        name: `电脑${i + 1}`,
        connected: true,
        isAI: true,
      };
      this.addEvent(`${this.players[i].name} 补位加入`);
    }
  }

  removeAiFillers() {
    for (let i = 0; i < 4; i++) {
      if (this.players[i] && this.players[i].isAI) this.players[i] = null;
    }
  }

  applyConfig(cfg) {
    if (!cfg || typeof cfg !== "object") return;
    if (typeof cfg.aiFillEnabled === "boolean") this.aiFillEnabled = cfg.aiFillEnabled;
    if (cfg.aiDelayMs !== undefined) {
      const n = Number(cfg.aiDelayMs);
      if (Number.isFinite(n)) this.aiDelayMs = Math.max(AI_DELAY_MIN_MS, Math.min(AI_DELAY_MAX_MS, Math.floor(n)));
    }
    if (!this.aiFillEnabled && (this.phase === "lobby" || this.phase === "ended")) this.removeAiFillers();
  }

  getAiDelayMs() {
    return this.aiDelayMs || AI_ACTION_DELAY_MS;
  }

  canStartGame() {
    const hasPhase = this.phase === "lobby" || this.phase === "ended";
    if (!hasPhase || !this.hasHuman()) return false;
    if (this.aiFillEnabled) return true;
    return this.players.every((p) => p && !p.isAI && p.connected);
  }

  isAiSeat(seat) {
    return !!(this.players[seat] && this.players[seat].isAI);
  }

  chooseDiscardIndex(seat) {
    const h = this.hands[seat];
    if (!h.length) return 0;
    const cnt = {};
    const table = {};
    for (let i = 0; i < h.length; i++) cnt[h[i]] = (cnt[h[i]] || 0) + 1;
    for (let p = 0; p < 4; p++) {
      for (let i = 0; i < this.discards[p].length; i++) table[this.discards[p][i]] = (table[this.discards[p][i]] || 0) + 1;
    }
    const lzOn = hasHiddenKongCondition(h, this.melds[seat]) && this.laizi;
    let bestIdx = 0;
    let bestScore = Infinity;
    for (let i = 0; i < h.length; i++) {
      const t = h[i];
      let keep = 0;
      const c = cnt[t] || 0;
      const seen = table[t] || 0;
      if (c >= 3) keep += 22;
      else if (c === 2) keep += 12;
      if (lzOn && t === this.laizi) keep += 18;
      if (!ih(t)) {
        const u = st(t);
        const n = nm(t);
        let near = 0;
        let gap = 0;
        for (let d = -1; d <= 1; d += 2) {
          const nn = n + d;
          if (nn >= 1 && nn <= 9) {
            const v = cnt[`${u}_${nn}`] || 0;
            if (v > 0) {
              near++;
              keep += 7 + Math.min(v, 2);
            }
          }
        }
        for (let d = -2; d <= 2; d += 4) {
          const nn2 = n + d;
          if (nn2 >= 1 && nn2 <= 9) {
            const v2 = cnt[`${u}_${nn2}`] || 0;
            if (v2 > 0) {
              gap++;
              keep += 3 + Math.min(v2, 2);
            }
          }
        }
        if (n >= 3 && n <= 7) keep += 2;
        if ((n === 1 || n === 9) && c === 1) keep -= 4;
        if (near === 0 && gap === 0 && c === 1) keep -= 7;
      } else {
        if (c === 1) keep -= 6;
        if (c >= 2) keep += 6;
      }
      keep -= Math.min(seen, 3) * 1.5;
      keep += Math.random() * 1.2;
      if (keep < bestScore) {
        bestScore = keep;
        bestIdx = i;
      }
    }
    return bestIdx;
  }

  startGame() {
    this.addAiFillers();
    this.phase = "playing";
    this.pendingClaims = null;
    this.clearClaimTimer();
    this.wall = sh(dk());
    this.hands = [[], [], [], []];
    this.melds = [[], [], [], []];
    this.discards = [[], [], [], []];
    this.lastTile = null;
    this.lastPlayer = -1;
    this.winner = null;
    this.winType = null;
    this.gangFlower = false;
    this.winningTile = null;
    this.lastDrawnSeat = -1;
    this.lastDrawnTile = null;
    this.pendingWinDrawTile = [null, null, null, null];
    this.dealer = (this.round - 1) % 4;
    this.current = this.dealer;
    for (let i = 0; i < 4; i++) {
      const n = i === this.dealer ? 14 : 13;
      for (let j = 0; j < n; j++) this.hands[i].push(this.wall.pop());
      if (i === this.dealer) {
        const hd = this.hands[this.dealer];
        this.lastDrawnSeat = this.dealer;
        this.lastDrawnTile = hd[hd.length - 1];
        this.pendingWinDrawTile[this.dealer] = this.lastDrawnTile;
      }
      this.hands[i] = sr(this.hands[i]);
    }
    this.determineLaiziFromTail();
    this.addEvent("牌局开始");
  }

  normalizeMeldState() {
    for (let seat = 0; seat < 4; seat++) {
      const src = Array.isArray(this.melds[seat]) ? this.melds[seat] : [];
      const out = [];
      for (let i = 0; i < src.length; i++) {
        const nm = normalizeMeld(src[i]);
        if (nm) out.push(nm);
      }
      this.melds[seat] = out;
    }
  }

  clearClaimTimer() {
    if (this.claimTimer) {
      clearTimeout(this.claimTimer);
      this.claimTimer = null;
    }
  }

  drawForSeat(seat) {
    if (this.wall.length <= this.tailLockedCount) {
      this.phase = "ended";
      this.winType = "draw";
      this.winner = null;
      this.winningTile = null;
      this.addEvent("流局：牌墙摸完");
      return null;
    }
    const t = this.wall.pop();
    this.lastDrawnSeat = seat;
    this.lastDrawnTile = t;
    this.pendingWinDrawTile[seat] = t;
    this.hands[seat].push(t);
    this.hands[seat] = sr(this.hands[seat]);
    return t;
  }

  removeNFromHand(seat, tile, n) {
    let rm = 0;
    for (let i = this.hands[seat].length - 1; i >= 0 && rm < n; i--) {
      if (this.hands[seat][i] === tile) {
        this.hands[seat].splice(i, 1);
        rm++;
      }
    }
    return rm === n;
  }

  getClaimOptions(discarder, tile) {
    this.normalizeMeldState();
    const optionsBySeat = {};
    for (let i = 1; i <= 3; i++) {
      const p = (discarder + i) % 4;
      const hand = this.hands[p].slice();
      const options = [];
      if (canHuFromDiscard(hand, this.melds[p], tile, this.laizi)) options.push("hu");
      let c = 0;
      for (let j = 0; j < hand.length; j++) if (hand[j] === tile) c++;
      if (c >= 2) options.push("peng");
      if (options.length) optionsBySeat[p] = options;
    }
    return optionsBySeat;
  }

  beginClaimWindow(discarder, tile) {
    const optionsBySeat = this.getClaimOptions(discarder, tile);
    if (!Object.keys(optionsBySeat).length) {
      this.advanceTurnAfterDiscard(discarder);
      return;
    }
    this.pendingClaims = {
      discarder,
      tile,
      optionsBySeat,
      responses: {},
      createdAt: Date.now(),
    };
    this.clearClaimTimer();
    this.claimTimer = setTimeout(() => {
      this.resolveClaims();
      if (this.onUpdate) this.onUpdate(this);
    }, CLAIM_TIMEOUT_MS);
  }

  setClaimResponse(seat, action) {
    if (!this.pendingClaims) return { ok: false, err: "当前没有可抢操作" };
    const opts = this.pendingClaims.optionsBySeat[seat];
    if (!opts) return { ok: false, err: "你当前没有可抢操作" };
    if (action === "pass") {
      this.pendingClaims.responses[seat] = { action: "pass" };
      this.resolveClaimsIfReady();
      return { ok: true };
    }
    if (opts.indexOf(action) < 0) return { ok: false, err: "该操作不合法" };
    this.pendingClaims.responses[seat] = { action };
    this.resolveClaimsIfReady();
    return { ok: true };
  }

  resolveClaimsIfReady() {
    if (!this.pendingClaims) return;
    const seats = Object.keys(this.pendingClaims.optionsBySeat);
    for (let i = 0; i < seats.length; i++) {
      if (!this.pendingClaims.responses[seats[i]]) return;
    }
    this.resolveClaims();
  }

  resolveClaims() {
    if (!this.pendingClaims) return;
    this.normalizeMeldState();
    const p = this.pendingClaims;
    const accepted = [];
    const seatKeys = Object.keys(p.optionsBySeat);
    for (let i = 0; i < seatKeys.length; i++) {
      const seat = Number(seatKeys[i]);
      const r = p.responses[seat];
      if (!r || r.action === "pass") continue;
      if (r.action === "hu" && !canHuFromDiscard(this.hands[seat], this.melds[seat], p.tile, this.laizi)) continue;
      const pri = r.action === "hu" ? 100 : 30;
      accepted.push({ seat, action: r.action, pri });
    }
    this.pendingClaims = null;
    this.clearClaimTimer();
    if (!accepted.length) {
      this.advanceTurnAfterDiscard(p.discarder);
      return;
    }
    accepted.sort((a, b) => {
      if (b.pri !== a.pri) return b.pri - a.pri;
      return this.seatOrderFrom(p.discarder, a.seat) - this.seatOrderFrom(p.discarder, b.seat);
    });
    const winner = accepted[0];
    if (winner.action === "hu") {
      this.hands[winner.seat].push(p.tile);
      this.hands[winner.seat] = sr(this.hands[winner.seat]);
      this.discards[p.discarder].pop();
      const hu = evalHu(this.hands[winner.seat], this.melds[winner.seat], this.laizi);
      this.phase = "ended";
      this.winner = winner.seat;
      this.winType = "discard";
      this.winningTile = p.tile;
      this.pendingWinDrawTile[winner.seat] = null;
      this.gangFlower = !!hu.gangFlower;
      this.addEvent(this.gangFlower ? `${this.players[winner.seat].name} 杠上开花` : `${this.players[winner.seat].name} 点炮胡 ${this.players[p.discarder].name}`);
      return;
    }
    const need = 2;
    if (!this.removeNFromHand(winner.seat, p.tile, need)) {
      this.advanceTurnAfterDiscard(p.discarder);
      return;
    }
    this.melds[winner.seat].push({
      type: winner.action,
      tiles: Array(need + 1).fill(p.tile),
      from: p.discarder,
    });
    this.discards[p.discarder].pop();
    this.lastTile = null;
    this.lastPlayer = -1;
    this.current = winner.seat;
    this.pendingWinDrawTile[winner.seat] = null;
    this.addEvent(`${this.players[winner.seat].name} 碰 ${dp(p.tile)}`);
  }

  advanceTurnAfterDiscard(discarder) {
    if (this.phase !== "playing") return;
    this.current = (discarder + 1) % 4;
    const dt = this.drawForSeat(this.current);
    if (!dt) return;
  }

  handleDiscard(seat, payload) {
    this.normalizeMeldState();
    if (this.phase !== "playing") return { ok: false, err: "牌局未在进行" };
    if (this.pendingClaims) return { ok: false, err: "请先处理抢牌操作" };
    if (this.current !== seat) return { ok: false, err: "还没轮到你出牌" };
    const idx = Number(payload.index);
    if (!Number.isInteger(idx) || idx < 0 || idx >= this.hands[seat].length) return { ok: false, err: "出牌索引无效" };
    const tile = this.hands[seat].splice(idx, 1)[0];
    this.lastTile = tile;
    this.lastPlayer = seat;
    this.discards[seat].push(tile);
    this.pendingWinDrawTile[seat] = null;
    this.addEvent(`${this.players[seat].name} 出牌 ${dp(tile)}`);
    this.beginClaimWindow(seat, tile);
    return { ok: true };
  }

  handleHu(seat) {
    this.normalizeMeldState();
    if (this.phase !== "playing") return { ok: false, err: "牌局未在进行" };
    if (this.pendingClaims) return this.setClaimResponse(seat, "hu");
    if (this.current !== seat) return { ok: false, err: "还没轮到你" };
    // 只有刚摸过牌才能胡（碰牌后不能直接胡）
    if (!this.pendingWinDrawTile[seat]) return { ok: false, err: "请先摸牌或打出一张牌" };
    const hu = evalHu(this.hands[seat], this.melds[seat], this.laizi);
    if (!hu.win) return { ok: false, err: "当前不能胡" };
    this.phase = "ended";
    this.winner = seat;
    this.winType = "self";
    let wt = this.pendingWinDrawTile[seat];
    if (wt == null || this.hands[seat].indexOf(wt) < 0) {
      wt = this.lastDrawnSeat === seat ? this.lastDrawnTile : null;
    }
    if (wt == null || this.hands[seat].indexOf(wt) < 0) {
      const h = this.hands[seat];
      wt = h.length ? h[h.length - 1] : null;
    }
    this.winningTile = wt;
    this.pendingWinDrawTile[seat] = null;
    this.gangFlower = !!hu.gangFlower;
    this.addEvent(this.gangFlower ? `${this.players[seat].name} 杠上开花` : `${this.players[seat].name} 自摸胡牌`);
    return { ok: true };
  }

  handlePeng(seat) {
    return this.setClaimResponse(seat, "peng");
  }

  handleGang(seat, payload) {
    return { ok: false, err: "当前规则无独立杠动作，胡牌时自动按杠上开花判定" };
  }

  handlePass(seat) {
    return this.setClaimResponse(seat, "pass");
  }

  getAvailableActions(seat) {
    this.normalizeMeldState();
    if (this.phase !== "playing") return [];
    if (this.pendingClaims) {
      const opts = this.pendingClaims.optionsBySeat[seat] || [];
      if (!opts.length) return [];
      return opts.concat(["pass"]);
    }
    if (this.current !== seat) return [];
    const acts = ["discard"];
    // 只有刚摸过牌才能胡（碰牌后不能直接胡）
    if (this.pendingWinDrawTile[seat] && evalHu(this.hands[seat], this.melds[seat], this.laizi).win) {
      acts.unshift("hu");
    }
    return acts;
  }

  getStateForSeat(seat) {
    this.normalizeMeldState();
    const players = this.players.map((p, idx) => ({
      seat: idx,
      name: p ? p.name : `空位${idx + 1}`,
      connected: !!(p && p.connected),
      isAI: !!(p && p.isAI),
    }));
    const handsView = this.hands.map((h, idx) => (idx === seat ? h.slice() : h.length));
    return {
      roomId: this.roomId,
      phase: this.phase,
      round: this.round,
      dealer: this.dealer,
      current: this.current,
      wallLeft: this.wall.length > this.tailLockedCount ? this.wall.length - this.tailLockedCount : 0,
      flipTile: this.flipTile,
      laizi: this.laizi,
      players,
      hand: handsView[seat],
      handCounts: this.hands.map((h) => h.length),
      allHands: this.phase === "ended" ? this.hands.map((h) => h.slice()) : null,
      melds: this.melds,
      discards: this.discards,
      lastTile: this.lastTile,
      lastPlayer: this.lastPlayer,
      winner: this.winner,
      winType: this.winType,
      gangFlower: this.gangFlower,
      winningTile:
        this.phase === "ended" && this.winner != null && this.winType !== "draw" ? this.winningTile : null,
      pendingClaims: this.pendingClaims
        ? {
            discarder: this.pendingClaims.discarder,
            tile: this.pendingClaims.tile,
            options: this.pendingClaims.optionsBySeat[seat] || [],
            timeoutAt: this.pendingClaims.createdAt + CLAIM_TIMEOUT_MS,
          }
        : null,
      availableActions: this.getAvailableActions(seat),
      events: this.events.slice(-6),
      aiConfig: { aiFillEnabled: this.aiFillEnabled, aiDelayMs: this.aiDelayMs },
    };
  }
}

const rooms = new Map();
let nextClientId = 1;
const aiSchedulers = new Map();

function getOrCreateRoom(roomId) {
  const id = roomId || makeRoomId();
  if (!rooms.has(id)) {
    const room = new MahjongRoom(id);
    room.onUpdate = (r) => {
      broadcastState(r);
      scheduleAiStep(r, r.getAiDelayMs());
    };
    rooms.set(id, room);
  }
  return rooms.get(id);
}

function send(client, type, payload) {
  if (!client.ws || client.ws.readyState !== 1) return;
  client.ws.send(JSON.stringify({ type, payload }));
}

function broadcastState(room) {
  for (let i = 0; i < 4; i++) {
    const p = room.players[i];
    if (!p || !p.connected || !p.client) continue;
    send(p.client, "state", room.getStateForSeat(i));
  }
}

function clearAiSchedule(roomId) {
  if (!aiSchedulers.has(roomId)) return;
  clearTimeout(aiSchedulers.get(roomId));
  aiSchedulers.delete(roomId);
}

function scheduleAiStep(room, delayMs) {
  if (!room || room.phase !== "playing") return;
  clearAiSchedule(room.roomId);
  const tid = setTimeout(() => {
    aiSchedulers.delete(room.roomId);
    runAiStep(room);
  }, delayMs);
  aiSchedulers.set(room.roomId, tid);
}

function runAiStep(room) {
  if (!room || room.phase !== "playing") return;
  room.normalizeMeldState();

  if (room.pendingClaims) {
    const seatKeys = Object.keys(room.pendingClaims.optionsBySeat);
    let acted = false;
    for (let i = 0; i < seatKeys.length; i++) {
      const seat = Number(seatKeys[i]);
      if (!room.isAiSeat(seat)) continue;
      if (room.pendingClaims.responses[seat]) continue;
      const opts = room.pendingClaims.optionsBySeat[seat] || [];
      let action = "pass";
      if (opts.indexOf("hu") >= 0) action = "hu";
      else if (opts.indexOf("peng") >= 0) action = "peng";
      room.setClaimResponse(seat, action);
      acted = true;
      if (!room.pendingClaims) break;
    }
    if (acted) {
      broadcastState(room);
      if (room.phase === "playing" && (room.pendingClaims || room.isAiSeat(room.current))) {
        scheduleAiStep(room, room.getAiDelayMs());
      }
    }
    return;
  }

  const seat = room.current;
  if (!room.isAiSeat(seat)) return;

  if (room.pendingWinDrawTile[seat] && evalHu(room.hands[seat], room.melds[seat], room.laizi).win) {
    room.handleHu(seat);
    broadcastState(room);
    return;
  }
  room.handleDiscard(seat, { index: room.chooseDiscardIndex(seat) });

  broadcastState(room);
  if (room.phase === "playing" && (room.pendingClaims || room.isAiSeat(room.current))) {
    scheduleAiStep(room, room.getAiDelayMs());
  }
}

function wsError(client, message) {
  send(client, "error", { message });
}

const server = http.createServer((req, res) => {
  const rawPath = String(req.url || "/").split("?")[0].split("#")[0];
  const target = rawPath === "/" ? "/index.html" : rawPath;
  const fp = path.join(__dirname, target);
  if (!fp.startsWith(__dirname)) {
    res.statusCode = 403;
    res.end("Forbidden");
    return;
  }
  fs.readFile(fp, (err, data) => {
    if (err) {
      res.statusCode = 404;
      res.end("Not found");
      return;
    }
    if (fp.endsWith(".html")) res.setHeader("Content-Type", "text/html; charset=utf-8");
    else if (fp.endsWith(".js")) res.setHeader("Content-Type", "application/javascript; charset=utf-8");
    else if (fp.endsWith(".json")) res.setHeader("Content-Type", "application/json; charset=utf-8");
    else if (fp.endsWith(".png")) res.setHeader("Content-Type", "image/png");
    else if (fp.endsWith(".svg")) res.setHeader("Content-Type", "image/svg+xml");
    else if (fp.endsWith(".css")) res.setHeader("Content-Type", "text/css; charset=utf-8");
    res.end(data);
  });
});

const wss = new WebSocketServer({ server });
wss.on("connection", (ws) => {
  const client = { id: `c${nextClientId++}`, ws, roomId: null, seat: null };

  ws.on("message", (buf) => {
    let msg;
    try {
      msg = JSON.parse(String(buf));
    } catch (_e) {
      wsError(client, "消息格式错误");
      return;
    }
    const type = msg.type;
    const payload = msg.payload || {};

    if (type === "createRoom") {
      if (client.roomId) return wsError(client, "你已在房间中");
      let roomId = makeRoomId();
      while (rooms.has(roomId)) roomId = makeRoomId();
      const room = getOrCreateRoom(roomId);
      room.addPlayer(client, payload.name || "房主");
      room.applyConfig(payload);
      send(client, "joined", { roomId, seat: client.seat });
      broadcastState(room);
      return;
    }

    if (type === "joinRoom") {
      if (client.roomId) return wsError(client, "你已在房间中");
      const roomId = String(payload.roomId || "").toUpperCase().trim();
      if (!roomId || !rooms.has(roomId)) return wsError(client, "房间不存在");
      const room = rooms.get(roomId);
      if (room.phase !== "lobby") return wsError(client, "牌局进行中，暂不支持中途加入");
      const seat = room.addPlayer(client, payload.name || "玩家");
      if (seat === null) return wsError(client, "房间已满");
      send(client, "joined", { roomId, seat });
      broadcastState(room);
      return;
    }

    if (!client.roomId || !rooms.has(client.roomId)) {
      wsError(client, "请先加入房间");
      return;
    }
    const room = rooms.get(client.roomId);
    const seat = client.seat;
    if (seat === null || seat === undefined) {
      wsError(client, "座位无效");
      return;
    }

    let result = { ok: true };
    if (type === "actionDiscard") result = room.handleDiscard(seat, payload);
    else if (type === "actionHu") result = room.handleHu(seat);
    else if (type === "actionPeng") result = room.handlePeng(seat);
    else if (type === "actionGang") result = room.handleGang(seat, payload);
    else if (type === "actionPass") result = room.handlePass(seat);
    else if (type === "startGame") {
      room.applyConfig(payload);
      if (room.canStartGame()) {
        if (room.phase === "ended") room.round += 1;
        room.startGame();
        scheduleAiStep(room, room.getAiDelayMs());
      }
      else result = { ok: false, err: room.aiFillEnabled ? "当前状态不允许开局" : "关闭AI补位时需4名真人玩家" };
    } else {
      result = { ok: false, err: "未知操作" };
    }

    if (!result.ok) wsError(client, result.err || "操作失败");
    broadcastState(room);
    if (result.ok) scheduleAiStep(room, room.getAiDelayMs());
  });

  ws.on("close", () => {
    if (!client.roomId || !rooms.has(client.roomId)) return;
    const room = rooms.get(client.roomId);
    room.removePlayer(client.id);
    room.addEvent(`座位${client.seat + 1} 断开连接`);
    broadcastState(room);
    scheduleAiStep(room, room.getAiDelayMs());
  });
});

server.listen(PORT, "0.0.0.0", () => {
  console.log(`Mahjong server running at http://0.0.0.0:${PORT}`);
});