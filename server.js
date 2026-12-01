const http = require("http");
const fs = require("fs");
const path = require("path");
const { WebSocketServer } = require("ws");

const PORT = process.env.PORT ? Number(process.env.PORT) : 8080;
const CLAIM_TIMEOUT_MS = 8000;
const AI_ACTION_DELAY_MS = 2000;
const AI_DELAY_MIN_MS = 150;
const AI_DELAY_MAX_MS = 3000;
/** 与客户端掷骰仪式时长对齐（含余量）：首局定庄+开牌，续局仅开牌；期间禁止出牌 */
const DICE_CEREMONY_DEALER_MS = 10000;
const DICE_CEREMONY_OPEN_MS = 4000;

/** 开局每人筹码；仅胡牌结算筹码；普通胡三家各付 5，带杠胡三家各付 10；局中杠不输赢。 */
const INITIAL_CHIPS = 100;
const CHIP_HU_NORMAL_FROM_EACH = 5;
const CHIP_HU_WITH_GANG_FROM_EACH = 10;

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

/** 无刻子时：面子分解（不含翻牌顶替）。 */
function tm(cnt, need) {
  if (need === 0) {
    let z = 0;
    for (const k in cnt) z += cnt[k];
    return z === 0;
  }
  let tot = 0;
  for (const k in cnt) tot += cnt[k];
  if (tot < need * 3) return false;
  const ks = Object.keys(cnt).sort((a, b) => ky(a) - ky(b));
  if (ks.length === 0) return false;
  const f = ks[0];
  const fc = cnt[f];

  if (fc >= 4) {
    const c = { ...cnt };
    c[f] -= 4;
    if (c[f] === 0) delete c[f];
    if (tm(c, need - 1)) return true;
  }
  if (fc >= 3) {
    const c = { ...cnt };
    c[f] -= 3;
    if (c[f] === 0) delete c[f];
    if (tm(c, need - 1)) return true;
  }
  if (!ih(f)) {
    const s = st(f);
    const n = nm(f);
    if (n <= 7) {
      const s2 = `${s}_${n + 1}`;
      const s3 = `${s}_${n + 2}`;
      const c2 = cnt[s2] || 0;
      const c3 = cnt[s3] || 0;
      if (c2 > 0 && c3 > 0) {
        const c = { ...cnt };
        c[f] -= 1;
        if (c[f] === 0) delete c[f];
        c[s2] -= 1;
        if (c[s2] === 0) delete c[s2];
        c[s3] -= 1;
        if (c[s3] === 0) delete c[s3];
        if (tm(c, need - 1)) return true;
      }
    }
  }
  return false;
}

/**
 * 雀头 + needMelds 组面子（顺/刻/杠）。
 * 默认分拆不以翻牌代替其它牌面；但若满足「真杠语境」（见 morphGangGate），可用 kongFlipMorphWinInner：
 * 任选手中一张非翻牌牌面的牌「视作」翻牌牌面参与分拆（阜阳规则：有杠时翻牌可当缺口用）。
 * 注意：仅「碰后手里还有一张」不够，必须已是明杠/碰形暗杠，或手中已有四张未开。
 */
function iWNeedCounts(cnt, needMelds) {
  if (needMelds < 0) return false;
  for (let pi = 0; pi < AT.length; pi++) {
    const pt = AT[pi];
    if ((cnt[pt] || 0) >= 2) {
      const c = { ...cnt };
      c[pt] -= 2;
      if (c[pt] === 0) delete c[pt];
      if (tm(c, needMelds)) return true;
    }
  }
  return false;
}

function iWNeedTiles(tiles, needMelds) {
  const cnt = {};
  for (let i = 0; i < tiles.length; i++) {
    const t = tiles[i];
    cnt[t] = (cnt[t] || 0) + 1;
  }
  return iWNeedCounts(cnt, needMelds);
}

function iWNeed(tiles, lzType, _hasKong, needMelds) {
  void lzType;
  void _hasKong;
  return iWNeedTiles(tiles, needMelds);
}

/**
 * 杠语境下：将手中某一种牌 x 的一张改为视作 lzType（张数不变），再判能否标准胡。
 */
function kongFlipMorphWinInner(handTiles, tableSlotCount, lzType, gangGateOk) {
  if (!gangGateOk || !lzType || !Array.isArray(handTiles)) return false;
  const needMelds = 4 - tableSlotCount;
  if (needMelds < 0) return false;
  const cnt = {};
  for (let i = 0; i < handTiles.length; i++) cnt[handTiles[i]] = (cnt[handTiles[i]] || 0) + 1;
  const keys = Object.keys(cnt);
  for (let ki = 0; ki < keys.length; ki++) {
    const x = keys[ki];
    if ((cnt[x] || 0) < 1) continue;
    if (x === lzType) continue;
    const c = { ...cnt };
    c[x]--;
    if (c[x] <= 0) delete c[x];
    c[lzType] = (c[lzType] || 0) + 1;
    if (iWNeedCounts(c, needMelds)) return true;
  }
  return false;
}

function countTile(tiles, tileId) {
  let n = 0;
  for (let i = 0; i < tiles.length; i++) if (tiles[i] === tileId) n++;
  return n;
}

function hasKong(melds) {
  for (let i = 0; i < melds.length; i++) {
    const m = melds[i];
    if (m && m.type === "gang") return true;
    if (m && m.type === "peng" && m.kongFourthHeld) return true;
  }
  return false;
}

/** 胡牌时每家支付的筹码：杠开花类（evalHu.gangFlower）或桌面已有杠/碰形暗杠视为带杠胡。 */
function huChipRateFromEach(huResult, melds) {
  if (!huResult || !huResult.win) return CHIP_HU_NORMAL_FROM_EACH;
  if (huResult.gangFlower || hasKong(melds)) return CHIP_HU_WITH_GANG_FROM_EACH;
  return CHIP_HU_NORMAL_FROM_EACH;
}

/** 局终展示：碰形暗杠在结算时按四张明杠发给客户端；当局进行中仍为 type peng + 三张。 */
function meldsForClientView(meldsBySeat, phase) {
  if (phase !== "ended" || !Array.isArray(meldsBySeat)) return meldsBySeat;
  return meldsBySeat.map((seatMelds) =>
    (Array.isArray(seatMelds) ? seatMelds : []).map((m) => {
      if (m && m.type === "peng" && m.kongFourthHeld && m.tiles && m.tiles.length) {
        const t = m.tiles[0];
        return { type: "gang", tiles: [t, t, t, t], from: typeof m.from === "number" ? m.from : -1 };
      }
      return m;
    })
  );
}

/**
 * 当局进行中下发状态：禁止出现四张明杠副露（大明杠仅允许在胡牌进入 ended 后由 meldsForClientView 展示）。
 * 若内部数据异常残留 type gang，降级为碰三张 + kongFourthHeld，避免旁家看到第四张。
 */
function meldsHideFaceUpGangDuringPlay(meldsBySeat) {
  if (!Array.isArray(meldsBySeat)) return meldsBySeat;
  return meldsBySeat.map((seatMelds) =>
    (Array.isArray(seatMelds) ? seatMelds : []).map((m) => {
      if (!m || m.type !== "gang" || !Array.isArray(m.tiles) || m.tiles.length < 4) return m;
      const t = m.tiles[0];
      return {
        type: "peng",
        tiles: [t, t, t],
        from: typeof m.from === "number" ? m.from : -1,
        kongFourthHeld: true,
      };
    })
  );
}

function normalizeMeld(m) {
  if (!m || typeof m !== "object") return null;
  const tilesIn = Array.isArray(m.tiles) ? m.tiles.slice() : [];
  if (m.type === "gang") {
    return {
      type: "gang",
      tiles: tilesIn.slice(0, 4),
      from: typeof m.from === "number" ? m.from : -1,
    };
  }
  const nm = {
    type: m.type,
    tiles: tilesIn.slice(0, 3),
    from: typeof m.from === "number" ? m.from : -1,
  };
  if (m.type === "peng" && m.kongFourthHeld) nm.kongFourthHeld = true;
  return nm;
}

/** 已胡牌型成立且手中有四张相同（暗杠），允许开杠；翻牌由牌尾翻拍确定，杠牌用手中原有四张。 */
function findAnGangTileCandidates(handTiles, melds, lzType) {
  if (!lzType || !Array.isArray(handTiles) || !handTiles.length) return [];
  if (!evalHu(handTiles, melds, lzType).win) return [];
  const cnt = {};
  for (let i = 0; i < handTiles.length; i++) cnt[handTiles[i]] = (cnt[handTiles[i]] || 0) + 1;
  return Object.keys(cnt).filter((t) => cnt[t] >= 4);
}

/** 碰形暗杠：桌面三张明示，第四张仍在手牌中；拆分胡牌时该张已计入副露杠，不得再参与「雀头+手中面子」计数。 */
function handTilesForStandardHu(tiles, melds) {
  const work = tiles.slice();
  if (!Array.isArray(melds)) return work;
  for (let i = 0; i < melds.length; i++) {
    const m = melds[i];
    if (m && m.type === "peng" && m.kongFourthHeld && m.tiles && m.tiles.length) {
      const t = m.tiles[0];
      let rm = -1;
      for (let j = work.length - 1; j >= 0; j--) {
        if (work[j] === t) {
          rm = j;
          break;
        }
      }
      if (rm < 0) return null;
      work.splice(rm, 1);
    }
  }
  return work;
}

/**
 * 翻牌变形 / 自摸翻牌相关的「真杠语境」：
 * 桌上有明杠/碰形暗杠，或手中已有四张未开同牌。
 * 不含「碰后手里还有一张」弱条件——否则 789 里那张同点会被误当成可杠，从而错误放行翻牌顶替。
 */
function hasGangContextForZimoFlipRule(tiles, melds) {
  if (hasKong(melds)) return true;
  const cnt = {};
  for (let i = 0; i < tiles.length; i++) cnt[tiles[i]] = (cnt[tiles[i]] || 0) + 1;
  return Object.keys(cnt).some((k) => cnt[k] >= 4);
}

/** 翻牌「视作」缺口仅在真杠语境下启用。 */
function morphGangGate(handTiles, melds) {
  return hasGangContextForZimoFlipRule(handTiles, melds);
}

/**
 * 仅用「非翻牌牌面」的手牌计数即可 tm 出将对 + needMelds 组面子 → 手中虽有翻牌同面张也未必要其参与（杠语境自摸禁例）。
 * 杠语境下与点炮「必须用翻牌」一致，禁止此类自摸。
 */
function canCompleteStandardHuSansLzFaceTiles(tiles, melds, lzType) {
  if (!lzType) return false;
  const work = handTilesForStandardHu(tiles, melds);
  if (!work) return false;
  const needMelds = 4 - melds.length;
  if (needMelds < 0) return false;
  const cntNoLz = {};
  for (let i = 0; i < work.length; i++) {
    if (work[i] !== lzType) cntNoLz[work[i]] = (cntNoLz[work[i]] || 0) + 1;
  }
  for (let pi = 0; pi < AT.length; pi++) {
    const pt = AT[pi];
    const pv = cntNoLz[pt] || 0;
    if (pv >= 2) {
      const c = { ...cntNoLz };
      c[pt] -= 2;
      if (c[pt] === 0) delete c[pt];
      if (tm(c, needMelds)) return true;
    }
  }
  return false;
}

function canWin(tiles, melds, lzType) {
  const needMelds = 4 - melds.length;
  if (needMelds < 0) return false;
  const work = handTilesForStandardHu(tiles, melds);
  if (!work) return false;
  if (iWNeed(work, lzType, hasKong(melds), needMelds)) return true;
  return kongFlipMorphWinInner(tiles, melds.length, lzType, morphGangGate(tiles, melds));
}

/** 从手牌恰好摘掉 n 张指定牌面；不足则返回 null。 */
function removeNCopiesFromHandTiles(tiles, tileId, n) {
  if (!Array.isArray(tiles) || n <= 0) return tiles.slice();
  const out = tiles.slice();
  let rm = 0;
  for (let i = out.length - 1; i >= 0 && rm < n; i--) {
    if (out[i] === tileId) {
      out.splice(i, 1);
      rm++;
    }
  }
  return rm === n ? out : null;
}

/** 桌上已有 tableSlotCount 组副露时，手牌能否拆成「一对将 + 剩余面子」。 */
function canWinWithTableSlots(tiles, tableSlotCount, lzType, meldsForBonus) {
  const needMelds = 4 - tableSlotCount;
  if (needMelds < 0) return false;
  void lzType;
  void meldsForBonus;
  return iWNeedTiles(tiles, needMelds);
}

/** 去掉手中全部「翻出牌面」张后仍能胡 → 未用上翻牌牌面参与成形。 */
function canWinSansLzFaceTiles(tiles, tableSlotCount, lzType, meldsForBonus) {
  if (!lzType) return false;
  const sans = tiles.filter((x) => x !== lzType);
  if (sans.length === tiles.length) return false;
  return canWinWithTableSlots(sans, tableSlotCount, lzType, meldsForBonus);
}

/**
 * 杠开花（手中四门）：暗杠视作占一组面子，从手牌卸三张同色参与成形（第四张仍在本分支的余下手牌中参与面子）。
 * 须有杠语境（桌上杠 / 碰形暗杠 / 手中四门或能与桌上副露衔接）；且胡牌拆分离不开「翻出牌面」至少一张。
 */
function evalHuGangFlowerQuadBranch(tiles, melds, lzType) {
  if (!lzType || !Array.isArray(tiles) || !tiles.length) return false;
  if (!(hasKong(melds) || hasHiddenKongCondition(tiles, melds))) return false;
  if (countTile(tiles, lzType) < 1) return false;
  const cnt = {};
  for (let i = 0; i < tiles.length; i++) cnt[tiles[i]] = (cnt[tiles[i]] || 0) + 1;
  const quadIds = Object.keys(cnt).filter((k) => cnt[k] >= 4);
  const virtualSlots = melds.length + 1;
  for (let i = 0; i < quadIds.length; i++) {
    const t = quadIds[i];
    const reduced = removeNCopiesFromHandTiles(tiles, t, 3);
    if (!reduced) continue;
    if (!canWinWithTableSlots(reduced, virtualSlots, lzType, melds)) continue;
    if (canWinSansLzFaceTiles(reduced, virtualSlots, lzType, melds)) continue;
    return true;
  }
  return false;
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

/** 胡牌判定时：手牌张数 + 副露明示张数（明杠 4、碰/碰形暗杠桌面 3；第四张在手牌里已计入）须恰好 14。 */
function physicalTileTotalForHu(handTiles, melds) {
  if (!Array.isArray(handTiles)) return -1;
  let n = handTiles.length;
  const ms = Array.isArray(melds) ? melds : [];
  for (let i = 0; i < ms.length; i++) {
    const m = ms[i];
    if (!m || !Array.isArray(m.tiles)) continue;
    if (m.type === "gang") n += 4;
    else if (m.type === "peng") n += 3;
  }
  return n;
}

function evalHu(tiles, melds, lzType) {
  const pt = physicalTileTotalForHu(tiles, melds);
  if (pt !== 14) return { win: false, gangFlower: false };
  // 手中（含刚摸入）满三张与翻出牌面相同的牌即可胡（与是否为「普通张」并行生效）
  if (lzType && countTile(tiles, lzType) >= 3) return { win: true, gangFlower: true };
  // 有杠语境下的「四门杠开花」：卸三张占一组面子，且成形须含至少一张翻出牌面实体张。
  if (evalHuGangFlowerQuadBranch(tiles, melds, lzType)) {
    return { win: true, gangFlower: true };
  }
  const kongCond = hasHiddenKongCondition(tiles, melds);
  const needMeldsStd = 4 - melds.length;
  const workStd = handTilesForStandardHu(tiles, melds);
  const plainWin =
    !!(workStd && needMeldsStd >= 0 && iWNeed(workStd, lzType, hasKong(melds), needMeldsStd));
  const morphWin =
    lzType &&
    needMeldsStd >= 0 &&
    !plainWin &&
    kongFlipMorphWinInner(tiles, melds.length, lzType, morphGangGate(tiles, melds));
  if (plainWin || morphWin) {
    if (
      plainWin &&
      lzType &&
      hasGangContextForZimoFlipRule(tiles, melds) &&
      canCompleteStandardHuSansLzFaceTiles(tiles, melds, lzType)
    ) {
      return { win: false, gangFlower: false };
    }
    return { win: true, gangFlower: kongCond };
  }
  return { win: false, gangFlower: false };
}

/** 点炮胡「有杠」门槛：四张明杠、碰形暗杠（桌面三张+手中藏一张）、桌上碰/杠且手中尚有该刻一张（尚未标记 kongFourthHeld）、或手中尚有四张未开。 */
function paohuGangGate(handTiles, melds) {
  if (!Array.isArray(melds)) melds = [];
  if (melds.some((m) => m && m.type === "gang")) return true;
  if (melds.some((m) => m && m.type === "peng" && m.kongFourthHeld)) return true;
  const cnt = {};
  for (let i = 0; i < handTiles.length; i++) cnt[handTiles[i]] = (cnt[handTiles[i]] || 0) + 1;
  if (Object.keys(cnt).some((k) => cnt[k] >= 4)) return true;
  for (let i = 0; i < melds.length; i++) {
    const m = melds[i];
    if (!m || !m.tiles || !m.tiles.length) continue;
    if (m.type !== "peng" && m.type !== "gang") continue;
    const t = m.tiles[0];
    if ((cnt[t] || 0) >= 1) return true;
  }
  return false;
}

/** 自摸胡：满三张翻出牌面时可直通胡（放行收尾张）；否则无杠时一二三与字牌禁收尾；有杠不限。
 */
function selfMoWinningTileForbidden(tile, lzType, handTiles, melds) {
  if (!tile) return true;
  if (paohuGangGate(handTiles, melds || [])) return false;
  if (lzType && countTile(handTiles, lzType) >= 3) return false;
  if (ih(tile)) return true;
  return nm(tile) <= 3;
}

/** 自摸收尾张：`pendingWinDrawTile` / `lastDrawn` 标识本轮摸入；起手即三张与翻牌同面时无摸牌记录，仍以翻牌牌面作收尾标识。 */
function resolveSelfMoWinTile(seat, handTiles, pendingWinDrawTile, lastDrawnSeat, lastDrawnTile, lzType, melds) {
  if (lzType && countTile(handTiles, lzType) >= 3) return lzType;
  let wt = pendingWinDrawTile[seat];
  if (wt != null && handTiles.indexOf(wt) >= 0) return wt;
  if (lastDrawnSeat === seat && lastDrawnTile != null && handTiles.indexOf(lastDrawnTile) >= 0) return lastDrawnTile;
  const ms = melds || [];
  if (
    lzType &&
    morphGangGate(handTiles, ms) &&
    physicalTileTotalForHu(handTiles, ms) === 14
  ) {
    const needM = 4 - ms.length;
    const work = handTilesForStandardHu(handTiles, ms);
    const plain = !!(work && needM >= 0 && iWNeed(work, lzType, hasKong(ms), needM));
    if (!plain && needM >= 0 && kongFlipMorphWinInner(handTiles, ms.length, lzType, true)) return lzType;
  }
  return null;
}

function canHuFromDiscard(handTiles, melds, discardTile, lzType) {
  if (!lzType) return false;
  const gangOk = paohuGangGate(handTiles, melds);
  if (!gangOk) return false;
  // 炮张可与翻牌同面：碰/杠已用到翻牌牌面即算「翻牌参与」，不要求其为万能替代。
  let sameCount = 0;
  for (let i = 0; i < handTiles.length; i++) if (handTiles[i] === discardTile) sameCount++;
  if (sameCount < 2) return false;
  let remaining = handTiles.slice();
  let removed = 0;
  for (let i = remaining.length - 1; i >= 0 && removed < 2; i--) {
    if (remaining[i] === discardTile) {
      remaining.splice(i, 1);
      removed++;
    }
  }
  let lzCount = 0;
  for (let i = 0; i < remaining.length; i++) if (remaining[i] === lzType) lzCount++;
  const needMelds = 4 - (melds.length + 1);
  const morphOk = morphGangGate(handTiles, melds);
  const slotMorph = kongFlipMorphWinInner(remaining, melds.length + 1, lzType, morphOk);
  const slotPlain = iWNeedTiles(remaining, needMelds);
  if (discardTile !== lzType && lzCount <= 0 && !slotMorph) return false;
  // 手中余牌若仅靠非翻牌牌面即可 tm 胡，且炮张亦非翻牌牌面，则不许点炮胡。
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
      if (tm(c, needMelds)) {
        canWinWithoutLz = true;
        break;
      }
    }
  }
  if (canWinWithoutLz && discardTile !== lzType && slotPlain && !slotMorph) return false;
  return slotPlain || slotMorph;
}

/** 大明杠点炮胡：用手牌三张 + 炮张组成明杠后，再判剩余能否杠语境点炮胡。 */
function canHuFromDiscardKong(handTiles, melds, discardTile, lzType, discarderSeat) {
  if (!lzType) return false;
  let sameCount = 0;
  for (let i = 0; i < handTiles.length; i++) if (handTiles[i] === discardTile) sameCount++;
  if (sameCount < 3) return false;
  const meldsWithGang = (melds || []).concat([
    {
      type: "gang",
      tiles: [discardTile, discardTile, discardTile, discardTile],
      from: typeof discarderSeat === "number" ? discarderSeat : -1,
    },
  ]);
  let remaining = handTiles.slice();
  let removed = 0;
  for (let i = remaining.length - 1; i >= 0 && removed < 3; i--) {
    if (remaining[i] === discardTile) {
      remaining.splice(i, 1);
      removed++;
    }
  }
  if (removed !== 3) return false;
  if (!paohuGangGate(remaining, meldsWithGang)) return false;
  let lzCount = 0;
  for (let i = 0; i < remaining.length; i++) if (remaining[i] === lzType) lzCount++;
  const gangRemainOk = morphGangGate(remaining, meldsWithGang);
  const morphPreview = kongFlipMorphWinInner(remaining, meldsWithGang.length, lzType, gangRemainOk);
  if (discardTile !== lzType && lzCount <= 0 && !morphPreview) return false;
  const needMelds = 4 - meldsWithGang.length;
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
      if (tm(c, needMelds)) {
        canWinWithoutLz = true;
        break;
      }
    }
  }
  const wc = handTilesForStandardHu(remaining, meldsWithGang);
  const slotPlain = !!(wc && needMelds >= 0 && iWNeed(wc, lzType, hasKong(meldsWithGang), needMelds));
  const slotMorph = kongFlipMorphWinInner(remaining, meldsWithGang.length, lzType, gangRemainOk);
  if (canWinWithoutLz && discardTile !== lzType && slotPlain && !slotMorph) return false;
  return canWin(remaining, meldsWithGang, lzType);
}

function canHuFromDiscardAny(handTiles, melds, discardTile, lzType, discarderSeat) {
  return (
    canHuFromDiscard(handTiles, melds, discardTile, lzType) ||
    canHuFromDiscardKong(handTiles, melds, discardTile, lzType, discarderSeat)
  );
}

function makeRoomId() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let out = "";
  for (let i = 0; i < 6; i++) out += chars[Math.floor(Math.random() * chars.length)];
  return out;
}

function makeReconnectToken() {
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}${Math.random().toString(36).slice(2, 8)}`;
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
    this.deadTailTiles = [];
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
    this.chips = [INITIAL_CHIPS, INITIAL_CHIPS, INITIAL_CHIPS, INITIAL_CHIPS];
    /** 本局开局时的四人筹码快照，用于结算弹窗显示「本局输赢」。 */
    this.roundChipBaseline = null;
    /** 本局掷骰开牌信息：两骰定门、定墩与抓牌顺序。 */
    this.dice = null;
    /** 本局四门掷骰定庄结果。 */
    this.dealerSelect = null;
    /** 客户端掷骰仪式结束前禁止出牌（时间戳 ms）。 */
    this.diceRevealUntil = 0;
  }

  isDiceRevealing() {
    return Date.now() < (this.diceRevealUntil || 0);
  }

  diceRevealRemainMs() {
    return Math.max(0, (this.diceRevealUntil || 0) - Date.now());
  }

  /** 保证四人筹码为有限整数，避免 NaN 导致结算被跳过或 JSON 变成 null。 */
  normalizeChipBalances() {
    if (!Array.isArray(this.chips)) {
      this.chips = [INITIAL_CHIPS, INITIAL_CHIPS, INITIAL_CHIPS, INITIAL_CHIPS];
      return;
    }
    while (this.chips.length < 4) this.chips.push(INITIAL_CHIPS);
    this.chips.length = 4;
    for (let i = 0; i < 4; i++) {
      const n = Number(this.chips[i]);
      this.chips[i] = Number.isFinite(n) ? Math.round(n) : INITIAL_CHIPS;
    }
  }

  /**
   * 自牌墙末端翻出首张非字牌：该张实体随牌尾摘除；`laizi` 标示翻牌牌面 ID（摸到三张与该牌面相同的手牌可直通胡）。
   * 与翻牌同 ID 的手牌仍是该牌面本身参与面子分拆，不作替代其它牌面的万能牌。
   */
  determineLaiziFromTail() {
    this.flipTile = null;
    this.laizi = null;
    this.deadTailTiles = [];
    const n = this.wall.length;
    if (!n) return;
    const offsets = [];
    for (let i = 1; i <= Math.ceil(n / 2); i++) {
      offsets.push(i * 2);
      offsets.push(i * 2 - 1);
    }
    let lockedDepth = 0;
    for (let i = 0; i < offsets.length; i++) {
      const off = offsets[i];
      if (off > n) continue;
      const tile = this.wall[n - off];
      lockedDepth = Math.max(lockedDepth, off);
      if (!ih(tile)) {
        this.flipTile = tile;
        this.laizi = tile;
        break;
      }
    }
    if (this.flipTile && lockedDepth > 0) {
      this.deadTailTiles = this.wall.splice(this.wall.length - lockedDepth, lockedDepth);
    }
  }

  seatOrderFrom(discarder, seat) {
    return (seat - discarder + 4) % 4;
  }

  addEvent(message) {
    this.events.push({ ts: Date.now(), message });
    if (this.events.length > 20) this.events.shift();
  }

  /** 胡牌结算：三家各付 `fromEach`，空位跳过；仅胡牌调用（流局勿调用）。 */
  applyHuChipPayment(winnerSeat, fromEach = CHIP_HU_NORMAL_FROM_EACH) {
    this.normalizeChipBalances();
    const w = Number(winnerSeat);
    if (!Number.isInteger(w) || w < 0 || w > 3 || !this.players[w]) return;
    let per = Number(fromEach);
    if (!Number.isFinite(per) || per <= 0) per = CHIP_HU_NORMAL_FROM_EACH;
    per = Math.round(per);
    let income = 0;
    for (let i = 0; i < 4; i++) {
      if (i === w) continue;
      if (!this.players[i]) continue;
      this.chips[i] -= per;
      income += per;
    }
    this.chips[w] += income;
    this.normalizeChipBalances();
    this.addEvent(`筹码：${this.players[w].name} 胡 +${income}（三家各 ${per}）`);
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
      reconnectToken: makeReconnectToken(),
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

  reconnectPlayer(client, seat, token, name) {
    const s = Number(seat);
    if (!Number.isInteger(s) || s < 0 || s > 3) return { ok: false, err: "座位无效" };
    const p = this.players[s];
    if (!p || p.isAI) return { ok: false, err: "座位不存在或已被占用" };
    if (!p.reconnectToken || p.reconnectToken !== String(token || "")) {
      return { ok: false, err: "重连凭证无效，请重新加入房间" };
    }
    const old = p.client;
    p.client = client;
    p.id = client.id;
    p.connected = true;
    if (name) p.name = String(name).slice(0, 12);
    client.roomId = this.roomId;
    client.seat = s;
    if (old && old !== client && old.ws && old.ws.readyState <= 1) {
      try {
        old.ws.close(4000, "replaced");
      } catch (_e) {
        /* ignore */
      }
    }
    this.addEvent(`${p.name} 重新连线`);
    return { ok: true, seat: s, reconnectToken: p.reconnectToken };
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

  /**
   * 四门定庄：四人各掷两骰一次，点数大者坐庄；并列最高则仅并列者重掷，直到决出唯一庄家。
   */
  rollForDealer() {
    const windNames = ["东", "南", "西", "北"];
    const results = [null, null, null, null];
    let active = [0, 1, 2, 3];
    let attempts = 0;
    while (active.length > 1 && attempts < 24) {
      attempts += 1;
      for (let i = 0; i < active.length; i++) {
        const seat = active[i];
        const d1 = 1 + Math.floor(Math.random() * 6);
        const d2 = 1 + Math.floor(Math.random() * 6);
        results[seat] = { seat, d1, d2, sum: d1 + d2, attempt: attempts };
      }
      let best = -1;
      for (let i = 0; i < active.length; i++) {
        const s = results[active[i]].sum;
        if (s > best) best = s;
      }
      active = active.filter((seat) => results[seat].sum === best);
    }
    this.dealer = active[0];
    this.dealerSelect = {
      rolls: results.map((r) =>
        r
          ? { seat: r.seat, d1: r.d1, d2: r.d2, sum: r.sum, attempt: r.attempt }
          : null
      ),
      attempts,
      dealerSeat: this.dealer,
    };
    const r = results[this.dealer];
    const pname = this.players[this.dealer] ? this.players[this.dealer].name : windNames[this.dealer];
    return `${pname}（${windNames[this.dealer]}）以 ${r.sum} 点坐庄`;
  }

  /**
   * 标准开牌掷骰（两颗）：
   * 1) 从庄家起算（庄=1）按座位顺时针数总和，落到谁就开谁门前牌墙；
   * 2) 从该家牌墙右侧起数「总和」墩，该墩起作为牌头；
   * 3) 抓牌顺序：庄 → 下家 → 对家 → 上家。
   * 牌墙按东→南→西→北四门各 17 墩（34 张）首尾相接。
   */
  rollDiceAndOpenWall() {
    const d1 = 1 + Math.floor(Math.random() * 6);
    const d2 = 1 + Math.floor(Math.random() * 6);
    const sum = d1 + d2;
    const breakSeat = (this.dealer + ((sum - 1) % 4) + 4) % 4;
    const WALL_PER = 34;
    const stacks = ((sum - 1) % 17) + 1;
    const base = breakSeat * WALL_PER;
    const startInWall = WALL_PER - stacks * 2;
    const openIndex = (base + startInWall + this.wall.length) % this.wall.length;
    this.wall = this.wall.slice(openIndex).concat(this.wall.slice(0, openIndex));
    const windNames = ["东", "南", "西", "北"];
    this.dice = {
      d1,
      d2,
      sum,
      breakSeat,
      openStacks: stacks,
      openIndex,
      dealOrder: [0, 1, 2, 3].map((i) => (this.dealer + i) % 4),
      dealerSelect: this.dealerSelect,
    };
    return `${windNames[breakSeat]}家墙右起第 ${stacks} 墩开牌（骰 ${d1}+${d2}=${sum}）`;
  }

  /** 按标准顺序发开局手牌：三轮各抓 4 张，再各抓 1 张，庄家最后多抓 1 张。 */
  dealOpeningHands() {
    const order = [0, 1, 2, 3].map((i) => (this.dealer + i) % 4);
    for (let r = 0; r < 3; r++) {
      for (let oi = 0; oi < 4; oi++) {
        const seat = order[oi];
        for (let k = 0; k < 4; k++) {
          if (!this.wall.length) break;
          this.hands[seat].push(this.wall.shift());
        }
      }
    }
    for (let oi = 0; oi < 4; oi++) {
      const seat = order[oi];
      if (this.wall.length) this.hands[seat].push(this.wall.shift());
    }
    if (this.wall.length) this.hands[this.dealer].push(this.wall.shift());
    const hd = this.hands[this.dealer];
    this.lastDrawnSeat = this.dealer;
    this.lastDrawnTile = hd.length ? hd[hd.length - 1] : null;
    this.pendingWinDrawTile[this.dealer] = this.lastDrawnTile;
    for (let i = 0; i < 4; i++) this.hands[i] = sr(this.hands[i]);
  }

  startGame() {
    const wasEnded = this.phase === "ended";
    const prevWinner = wasEnded ? this.winner : null;
    const prevWinType = wasEnded ? this.winType : null;
    const prevDealer = this.dealer;
    if (wasEnded) this.round += 1;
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
    this.dice = null;
    this.dealerSelect = null;
    // 首局四门掷骰定庄；之后赢家坐庄，流局则庄家连庄。
    if (!wasEnded) {
      const dealerMsg = this.rollForDealer();
      this.addEvent(`四门掷骰定庄：${dealerMsg}`);
    } else if (prevWinType !== "draw" && prevWinner != null) {
      this.dealer = prevWinner;
      const windNames = ["东", "南", "西", "北"];
      const pname = this.players[this.dealer] ? this.players[this.dealer].name : windNames[this.dealer];
      this.addEvent(`多局续庄：${pname}（${windNames[this.dealer]}）上局胡牌，本局坐庄`);
    } else {
      this.dealer = prevDealer;
      const windNames = ["东", "南", "西", "北"];
      const pname = this.players[this.dealer] ? this.players[this.dealer].name : windNames[this.dealer];
      this.addEvent(`流局连庄：${pname}（${windNames[this.dealer]}）继续坐庄`);
    }
    this.current = this.dealer;
    const diceMsg = this.rollDiceAndOpenWall();
    this.addEvent(`庄家掷骰开牌：${diceMsg}；抓牌顺序庄→下→对→上`);
    // 先定翻牌并摘掉牌尾翻出区（翻出张及其后方），再发牌；此后仅从剩余墙头摸牌。
    this.determineLaiziFromTail();
    if (this.deadTailTiles.length > 0 && this.laizi) {
      this.addEvent(`牌尾翻出翻牌 ${dp(this.laizi)}，翻出区 ${this.deadTailTiles.length} 张已从牌墙移除`);
    }
    this.dealOpeningHands();
    this.normalizeChipBalances();
    this.roundChipBaseline = this.chips.slice();
    // 服务端已发牌，但出牌须等客户端掷骰仪式结束（对齐网页 dice-lock）
    this.diceRevealUntil = Date.now() + diceCeremonyDelayMs(this);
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
    if (this.wall.length <= 0) {
      this.phase = "ended";
      this.winType = "draw";
      this.winner = null;
      this.winningTile = null;
      this.addEvent("流局：牌墙摸完");
      return null;
    }
    const t = this.wall.shift();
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
      if (canHuFromDiscardAny(hand, this.melds[p], tile, this.laizi, discarder)) options.push("hu");
      let c = 0;
      for (let j = 0; j < hand.length; j++) if (hand[j] === tile) c++;
      // 可杠胡时仍提供「杠」仅用于胡牌；想吃进但不暴露四张明杠时用「碰」（三张明示、手中留一张，记碰形暗杠）。
      if (c >= 3 && canHuFromDiscardKong(hand, this.melds[p], tile, this.laizi, discarder)) options.push("gang");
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
      if (r.action === "hu" && !canHuFromDiscardAny(this.hands[seat], this.melds[seat], p.tile, this.laizi, p.discarder))
        continue;
      if (r.action === "gang" && !canHuFromDiscardKong(this.hands[seat], this.melds[seat], p.tile, this.laizi, p.discarder))
        continue;
      const pri = r.action === "hu" || r.action === "gang" ? 100 : 30;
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
    if (winner.action === "hu" || winner.action === "gang") {
      const hs = winner.seat;
      const handBefore = this.hands[hs];
      const meldsBefore = this.melds[hs];
      const kongHu = canHuFromDiscardKong(handBefore, meldsBefore, p.tile, this.laizi, p.discarder);
      const pengHu = canHuFromDiscard(handBefore, meldsBefore, p.tile, this.laizi);
      if (winner.action === "gang") {
        if (!kongHu) {
          this.advanceTurnAfterDiscard(p.discarder);
          return;
        }
      } else if (!kongHu && !pengHu) {
        this.advanceTurnAfterDiscard(p.discarder);
        return;
      }
      this.discards[p.discarder].pop();
      if (winner.action === "gang" || kongHu) {
        if (!this.removeNFromHand(hs, p.tile, 3)) {
          this.discards[p.discarder].push(p.tile);
          this.advanceTurnAfterDiscard(p.discarder);
          return;
        }
        this.melds[hs].push({
          type: "gang",
          tiles: [p.tile, p.tile, p.tile, p.tile],
          from: p.discarder,
        });
        this.hands[hs] = sr(this.hands[hs]);
      } else {
        this.hands[hs].push(p.tile);
        this.hands[hs] = sr(this.hands[hs]);
      }
      const hu = evalHu(this.hands[hs], this.melds[hs], this.laizi);
      this.phase = "ended";
      this.winner = winner.seat;
      this.winType = "discard";
      this.winningTile = p.tile;
      this.pendingWinDrawTile[winner.seat] = null;
      this.gangFlower = !!hu.gangFlower;
      this.addEvent(
        this.gangFlower
          ? `${this.players[winner.seat].name} 杠上开花 ${dp(p.tile)}`
          : `${this.players[winner.seat].name} 点炮胡 ${this.players[p.discarder].name}（${dp(p.tile)}）`
      );
      const rate = huChipRateFromEach(hu, this.melds[hs]);
      this.applyHuChipPayment(winner.seat, rate);
      return;
    }
    const hs = winner.seat;
    let sameBefore = 0;
    for (let j = 0; j < this.hands[hs].length; j++) if (this.hands[hs][j] === p.tile) sameBefore++;
    const need = 2;
    if (!this.removeNFromHand(hs, p.tile, need)) {
      this.advanceTurnAfterDiscard(p.discarder);
      return;
    }
    const pengMeld = {
      type: "peng",
      tiles: Array(need + 1).fill(p.tile),
      from: p.discarder,
    };
    if (sameBefore >= 3) pengMeld.kongFourthHeld = true;
    this.melds[hs].push(pengMeld);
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
    if (this.isDiceRevealing()) return { ok: false, err: "掷骰开牌中，请稍候" };
    if (this.pendingClaims) return { ok: false, err: "请先处理抢牌操作" };
    if (this.current !== seat) return { ok: false, err: "还没轮到你出牌" };
    const idx = Number(payload.index);
    if (!Number.isInteger(idx) || idx < 0 || idx >= this.hands[seat].length) return { ok: false, err: "出牌索引无效" };
    const tile = this.hands[seat].splice(idx, 1)[0];
    this.lastTile = tile;
    this.lastPlayer = seat;
    this.discards[seat].push(tile);
    this.pendingWinDrawTile[seat] = null;
    this.lastDrawnSeat = -1;
    this.lastDrawnTile = null;
    this.addEvent(`${this.players[seat].name} 出牌 ${dp(tile)}`);
    this.beginClaimWindow(seat, tile);
    return { ok: true };
  }

  handleHu(seat) {
    this.normalizeMeldState();
    if (this.phase !== "playing") return { ok: false, err: "牌局未在进行" };
    if (this.pendingClaims) return this.setClaimResponse(seat, "hu");
    if (this.current !== seat) return { ok: false, err: "还没轮到你" };
    const hu = evalHu(this.hands[seat], this.melds[seat], this.laizi);
    if (!hu.win) return { ok: false, err: "当前不能胡" };
    const wt = resolveSelfMoWinTile(seat, this.hands[seat], this.pendingWinDrawTile, this.lastDrawnSeat, this.lastDrawnTile, this.laizi, this.melds[seat]);
    if (!wt) return { ok: false, err: "请先摸牌或打出一张牌" };
    if (selfMoWinningTileForbidden(wt, this.laizi, this.hands[seat], this.melds[seat])) {
      return { ok: false, err: "无杠时一二三万筒条及字牌不能自摸收尾胡；有明杠或手有四张同牌后可自摸" };
    }
    this.phase = "ended";
    this.winner = seat;
    this.winType = "self";
    this.winningTile = wt;
    this.pendingWinDrawTile[seat] = null;
    this.gangFlower = !!hu.gangFlower;
    this.addEvent(this.gangFlower ? `${this.players[seat].name} 杠上开花 ${dp(wt)}` : `${this.players[seat].name} 自摸胡牌（${dp(wt)}）`);
    const rate = huChipRateFromEach(hu, this.melds[seat]);
    this.applyHuChipPayment(seat, rate);
    return { ok: true };
  }

  handlePeng(seat) {
    return this.setClaimResponse(seat, "peng");
  }

  handleGang(seat, payload) {
    this.normalizeMeldState();
    if (this.phase !== "playing") return { ok: false, err: "牌局未在进行" };
    if (this.pendingClaims) {
      const opts = this.pendingClaims.optionsBySeat[seat] || [];
      if (opts.indexOf("gang") >= 0) return this.setClaimResponse(seat, "gang");
      return { ok: false, err: "当前抢牌只能碰或胡" };
    }
    if (this.current !== seat) return { ok: false, err: "还没轮到你" };
    if (!this.pendingWinDrawTile[seat]) return { ok: false, err: "请先摸牌后再杠" };
    if (!this.laizi) return { ok: false, err: "未定义翻牌，无法杠" };
    const candidates = findAnGangTileCandidates(this.hands[seat], this.melds[seat], this.laizi);
    if (!candidates.length) return { ok: false, err: "当前不能暗杠（须已成胡牌型且手有四张相同）" };
    let tile = typeof payload.tile === "string" ? payload.tile : null;
    if (!tile && Number.isInteger(Number(payload.index))) {
      const ix = Number(payload.index);
      if (ix >= 0 && ix < this.hands[seat].length) tile = this.hands[seat][ix];
    }
    if (!tile && candidates.length === 1) tile = candidates[0];
    if (!tile || candidates.indexOf(tile) < 0) {
      return { ok: false, err: candidates.length === 1 ? `请杠：${dp(candidates[0])}` : "请选择四张相同的可杠牌" };
    }
    if (countTile(this.hands[seat], tile) < 4) return { ok: false, err: "杠牌失败：须手中四张相同" };
    if (!this.removeNFromHand(seat, tile, 3)) return { ok: false, err: "杠牌失败：手牌不足三张" };
    this.melds[seat].push({
      type: "peng",
      tiles: [tile, tile, tile],
      from: seat,
      kongFourthHeld: true,
    });
    this.hands[seat] = sr(this.hands[seat]);
    this.normalizeMeldState();
    this.addEvent(`${this.players[seat].name} 暗杠 ${dp(tile)}（三张明示，手中留一张，胡牌计杠）`);
    const dt = this.drawForSeat(seat);
    if (!dt) return { ok: true };
    return { ok: true };
  }

  handlePass(seat) {
    return this.setClaimResponse(seat, "pass");
  }

  getAvailableActions(seat) {
    this.normalizeMeldState();
    if (this.phase !== "playing") return [];
    // 掷骰仪式期间不下发操作，客户端与网页 dice-lock 一致
    if (this.isDiceRevealing()) return [];
    if (this.pendingClaims) {
      const opts = this.pendingClaims.optionsBySeat[seat] || [];
      if (!opts.length) return [];
      return opts.concat(["pass"]);
    }
    if (this.current !== seat) return [];
    const acts = ["discard"];
    const wt0 = resolveSelfMoWinTile(seat, this.hands[seat], this.pendingWinDrawTile, this.lastDrawnSeat, this.lastDrawnTile, this.laizi, this.melds[seat]);
    if (
      wt0 &&
      evalHu(this.hands[seat], this.melds[seat], this.laizi).win &&
      !selfMoWinningTileForbidden(wt0, this.laizi, this.hands[seat], this.melds[seat])
    ) {
      acts.unshift("hu");
    }
    if (
      resolveSelfMoWinTile(seat, this.hands[seat], this.pendingWinDrawTile, this.lastDrawnSeat, this.lastDrawnTile, this.laizi, this.melds[seat]) &&
      findAnGangTileCandidates(this.hands[seat], this.melds[seat], this.laizi).length > 0
    ) {
      acts.splice(acts.indexOf("discard"), 0, "gang");
    }
    return acts;
  }

  getStateForSeat(seat) {
    this.normalizeMeldState();
    this.normalizeChipBalances();
    const players = this.players.map((p, idx) => ({
      seat: idx,
      name: p ? p.name : `空位${idx + 1}`,
      connected: !!(p && p.connected),
      isAI: !!(p && p.isAI),
      chips: this.chips[idx],
    }));
    const handsView = this.hands.map((h, idx) => (idx === seat ? h.slice() : h.length));
    return {
      roomId: this.roomId,
      phase: this.phase,
      round: this.round,
      dealer: this.dealer,
      current: this.current,
      dice: this.dice
        ? {
            d1: this.dice.d1,
            d2: this.dice.d2,
            sum: this.dice.sum,
            breakSeat: this.dice.breakSeat,
            openStacks: this.dice.openStacks,
            dealOrder: this.dice.dealOrder.slice(),
            dealerSelect: this.dealerSelect
              ? {
                  attempts: this.dealerSelect.attempts,
                  dealerSeat: this.dealerSelect.dealerSeat,
                  rolls: this.dealerSelect.rolls.map((r) =>
                    r ? { seat: r.seat, d1: r.d1, d2: r.d2, sum: r.sum, attempt: r.attempt } : null
                  ),
                }
              : null,
          }
        : null,
      wallLeft: this.wall.length,
      deadTailCount: this.deadTailTiles.length,
      deadTailTiles: this.deadTailTiles.slice(),
      flipTile: this.flipTile,
      laizi: this.laizi,
      players,
      chips: this.chips.slice(),
      chipDeltaThisRound:
        this.phase === "ended" &&
        Array.isArray(this.roundChipBaseline) &&
        this.roundChipBaseline.length === 4
          ? [0, 1, 2, 3].map((i) => this.chips[i] - this.roundChipBaseline[i])
          : null,
      hand: handsView[seat],
      handCounts: this.hands.map((h) => h.length),
      allHands: this.phase === "ended" ? this.hands.map((h) => h.slice()) : null,
      melds: meldsForClientView(
        this.phase === "playing" ? meldsHideFaceUpGangDuringPlay(this.melds) : this.melds,
        this.phase
      ),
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
      diceRevealUntil: this.diceRevealUntil || 0,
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

function diceCeremonyDelayMs(room) {
  const ds = room && room.dice && room.dice.dealerSelect;
  const hasSelect = !!(ds && Array.isArray(ds.rolls) && ds.rolls.length);
  return hasSelect ? DICE_CEREMONY_DEALER_MS : DICE_CEREMONY_OPEN_MS;
}

const diceUnlockTimers = new Map();

function clearDiceUnlock(roomId) {
  if (!diceUnlockTimers.has(roomId)) return;
  clearTimeout(diceUnlockTimers.get(roomId));
  diceUnlockTimers.delete(roomId);
}

/** 掷骰仪式结束后补发状态（开放 availableActions）并启动 AI */
function scheduleDiceRevealUnlock(room) {
  if (!room) return;
  clearDiceUnlock(room.roomId);
  const wait = typeof room.diceRevealRemainMs === "function" ? room.diceRevealRemainMs() : 0;
  const tid = setTimeout(() => {
    diceUnlockTimers.delete(room.roomId);
    if (!room || room.phase !== "playing") return;
    room.diceRevealUntil = 0;
    broadcastState(room);
    scheduleAiStep(room, room.getAiDelayMs());
  }, Math.max(0, wait) + 40);
  diceUnlockTimers.set(room.roomId, tid);
}

function scheduleAiStep(room, delayMs) {
  if (!room) return;
  if (room.phase !== "playing") {
    clearAiSchedule(room.roomId);
    return;
  }
  clearAiSchedule(room.roomId);
  const revealWait = typeof room.diceRevealRemainMs === "function" ? room.diceRevealRemainMs() : 0;
  const delay = Math.max(0, Number(delayMs) || 0) + (revealWait > 0 ? revealWait : 0);
  const tid = setTimeout(() => {
    aiSchedulers.delete(room.roomId);
    runAiStep(room);
  }, delay);
  aiSchedulers.set(room.roomId, tid);
}

function runAiStep(room) {
  if (!room || room.phase !== "playing") return;
  if (typeof room.isDiceRevealing === "function" && room.isDiceRevealing()) {
    scheduleAiStep(room, room.diceRevealRemainMs() + 80);
    return;
  }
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
      else if (opts.indexOf("gang") >= 0) action = "gang";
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

  const aiWt = resolveSelfMoWinTile(seat, room.hands[seat], room.pendingWinDrawTile, room.lastDrawnSeat, room.lastDrawnTile, room.laizi, room.melds[seat]);
  if (
    aiWt &&
    !selfMoWinningTileForbidden(aiWt, room.laizi, room.hands[seat], room.melds[seat]) &&
    evalHu(room.hands[seat], room.melds[seat], room.laizi).win
  ) {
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
    else if (fp.endsWith(".webp")) res.setHeader("Content-Type", "image/webp");
    else if (fp.endsWith(".svg")) res.setHeader("Content-Type", "image/svg+xml");
    else if (fp.endsWith(".css")) res.setHeader("Content-Type", "text/css; charset=utf-8");
    else if (fp.endsWith(".txt")) res.setHeader("Content-Type", "text/plain; charset=utf-8");
    if (/\.(?:png|webp|svg|jpg|jpeg|gif|woff2?)$/i.test(fp)) {
      res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
    } else if (fp.endsWith(".html")) {
      res.setHeader("Cache-Control", "no-cache");
    } else if (/MP_verify_/i.test(fp) || fp.endsWith(".txt")) {
      res.setHeader("Cache-Control", "no-cache");
    }
    res.end(data);
  });
});

const WS_HEARTBEAT_MS = 25000;

const wss = new WebSocketServer({ server });
wss.on("connection", (ws) => {
  const client = { id: `c${nextClientId++}`, ws, roomId: null, seat: null };
  ws.isAlive = true;
  ws.on("pong", () => {
    ws.isAlive = true;
  });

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

    if (type === "ping") {
      ws.isAlive = true;
      send(client, "pong", { t: Date.now() });
      return;
    }

    if (type === "createRoom") {
      if (client.roomId) return wsError(client, "你已在房间中");
      let roomId = makeRoomId();
      while (rooms.has(roomId)) roomId = makeRoomId();
      const room = getOrCreateRoom(roomId);
      room.addPlayer(client, payload.name || "房主");
      room.applyConfig(payload);
      const p = room.players[client.seat];
      send(client, "joined", {
        roomId,
        seat: client.seat,
        reconnectToken: p && p.reconnectToken,
        reconnected: false,
      });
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
      const p = room.players[seat];
      send(client, "joined", {
        roomId,
        seat,
        reconnectToken: p && p.reconnectToken,
        reconnected: false,
      });
      broadcastState(room);
      return;
    }

    if (type === "reconnect") {
      if (client.roomId) return wsError(client, "你已在房间中");
      const roomId = String(payload.roomId || "").toUpperCase().trim();
      if (!roomId || !rooms.has(roomId)) return wsError(client, "房间不存在或已解散");
      const room = rooms.get(roomId);
      const result = room.reconnectPlayer(client, payload.seat, payload.token, payload.name);
      if (!result.ok) return wsError(client, result.err || "重连失败");
      send(client, "joined", {
        roomId,
        seat: result.seat,
        reconnectToken: result.reconnectToken,
        reconnected: true,
      });
      broadcastState(room);
      scheduleAiStep(room, room.getAiDelayMs());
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
    let nextAiDelay = null;
    if (type === "actionDiscard") result = room.handleDiscard(seat, payload);
    else if (type === "actionHu") result = room.handleHu(seat);
    else if (type === "actionPeng") result = room.handlePeng(seat);
    else if (type === "actionGang") result = room.handleGang(seat, payload);
    else if (type === "actionPass") result = room.handlePass(seat);
    else if (type === "startGame") {
      room.applyConfig(payload);
      if (room.canStartGame()) {
        // 局数递增由 startGame 内部处理，避免重复 +1
        room.startGame();
        nextAiDelay = "dice-unlock";
      }
      else result = { ok: false, err: room.aiFillEnabled ? "当前状态不允许开局" : "关闭AI补位时需4名真人玩家" };
    } else {
      result = { ok: false, err: "未知操作" };
    }

    if (!result.ok) wsError(client, result.err || "操作失败");
    broadcastState(room);
    if (result.ok) {
      if (nextAiDelay === "dice-unlock") scheduleDiceRevealUnlock(room);
      else scheduleAiStep(room, room.getAiDelayMs());
    }
  });

  ws.on("close", () => {
    if (!client.roomId || !rooms.has(client.roomId)) return;
    const room = rooms.get(client.roomId);
    const p = room.players[client.seat];
    // 仅当前仍绑定本连接时才标离线（避免被重连顶替后误踢）
    if (p && p.client === client) {
      room.removePlayer(client.id);
      room.addEvent(`座位${client.seat + 1} 断开连接`);
      broadcastState(room);
      scheduleAiStep(room, room.getAiDelayMs());
    }
  });
});

setInterval(() => {
  wss.clients.forEach((ws) => {
    if (ws.isAlive === false) {
      try {
        ws.terminate();
      } catch (_e) {
        /* ignore */
      }
      return;
    }
    ws.isAlive = false;
    try {
      ws.ping();
    } catch (_e) {
      try {
        ws.terminate();
      } catch (_e2) {
        /* ignore */
      }
    }
  });
}, WS_HEARTBEAT_MS);

server.listen(PORT, "0.0.0.0", () => {
  console.log(`Mahjong server running at http://0.0.0.0:${PORT}`);
});