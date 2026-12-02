/**
 * 阜阳麻将 · 全部获胜路径回归测试
 * 规则要点：胡牌合计恒为 14 张；杠占 1 面子（按 3 张计），第四张换成翻牌面组牌。
 * 运行：node test/hu-win-methods.test.js
 */
const assert = require("assert");
const hu = require("./load-hu-logic");

const {
  evalHu,
  canWin,
  canHuFromDiscard,
  canHuFromDiscardKong,
  canHuFromDiscardAny,
  selfMoWinningTileForbidden,
  physicalTileTotalForHu,
  handTilesForStandardHu,
  handsForClientShowdown,
  meldsForClientView,
  huChipRateFromEach,
  paohuGangGate,
  canCompleteStandardHuSansLzFaceTiles,
  CHIP_HU_NORMAL_FROM_EACH,
  CHIP_HU_WITH_GANG_FROM_EACH,
} = hu;

let passed = 0;
let failed = 0;
const failures = [];

function check(name, fn) {
  try {
    fn();
    passed += 1;
    console.log("  ✓ " + name);
  } catch (e) {
    failed += 1;
    failures.push({ name, err: e.message || String(e) });
    console.log("  ✗ " + name);
    console.log("    " + (e.message || e));
  }
}

function T(...ids) {
  return ids.slice();
}
function peng(tile, from) {
  return { type: "peng", tiles: [tile, tile, tile], from: from == null ? -1 : from };
}
function gang(tile, from) {
  return { type: "gang", tiles: [tile, tile, tile, tile], from: from == null ? -1 : from };
}
function pengKongHeld(tile, from) {
  return {
    type: "peng",
    tiles: [tile, tile, tile],
    from: from == null ? -1 : from,
    kongFourthHeld: true,
  };
}

function assertWin(hand, melds, lz, note) {
  const r = evalHu(hand, melds || [], lz);
  assert.strictEqual(r.win, true, (note || "应胡") + " got " + JSON.stringify(r));
  return r;
}
function assertLose(hand, melds, lz, note) {
  const r = evalHu(hand, melds || [], lz);
  assert.strictEqual(r.win, false, (note || "不应胡") + " got " + JSON.stringify(r));
  return r;
}

console.log("\n=== 0. 有杠也是 14 张 ===");
check("明杠按 3 张计面子：手 11 + 副露 3 = 14", () => {
  const melds = [gang("wan_9")];
  const hand = T(
    "tiao_2", "tiao_3", "tiao_4",
    "tong_1", "tong_2", "tong_3",
    "tong_5", "tong_5", "tong_5",
    "wan_1", "wan_1"
  );
  assert.strictEqual(hand.length, 11);
  assert.strictEqual(physicalTileTotalForHu(hand, melds), 14);
  assertWin(hand, melds, "tiao_2");
});

check("碰形暗杠：手 11（含第四张）+ 桌面 3 = 14；第四张换成翻牌", () => {
  const lz = "tiao_2";
  const melds = [pengKongHeld("wan_5")];
  // 第四张五万换成二条后：234条 + 123筒 + 777筒 + 99万
  const hand = T(
    "wan_5",
    "tiao_3", "tiao_4",
    "tong_1", "tong_2", "tong_3",
    "tong_7", "tong_7", "tong_7",
    "wan_9", "wan_9"
  );
  assert.strictEqual(hand.length, 11);
  assert.strictEqual(physicalTileTotalForHu(hand, melds), 14);
  const work = handTilesForStandardHu(hand, melds, lz);
  assert.strictEqual(work.filter((x) => x === "wan_5").length, 0);
  assert.strictEqual(work.filter((x) => x === lz).length, 1);
  assertWin(hand, melds, lz);
});

check("异常 15 张（手 12 + 碰 3）不得胡——对局中也不应出现", () => {
  const melds = [pengKongHeld("wan_5")];
  const hand = T(
    "wan_5",
    "tiao_2", "tiao_3", "tiao_4",
    "tong_1", "tong_2", "tong_3",
    "tong_7", "tong_7", "tong_7",
    "wan_9", "wan_9"
  );
  assert.strictEqual(physicalTileTotalForHu(hand, melds), 15);
  assertLose(hand, melds, "tiao_2", "永远不应出现 15 张可胡");
});

check("暗杠后不补摸：手 11 + 桌面 3 = 14（第四张换成翻牌）", () => {
  const lz = "tiao_2";
  const melds = [pengKongHeld("wan_5")];
  // 扣掉三张五万后：手里留第四张 + 三四条 + 123筒 + 777筒 + 99万
  // 拆胡时五万换成二条 → 二三四条
  const after = T(
    "wan_5",
    "tiao_3", "tiao_4",
    "tong_1", "tong_2", "tong_3",
    "tong_7", "tong_7", "tong_7",
    "wan_9", "wan_9"
  );
  assert.strictEqual(after.length, 11);
  assert.strictEqual(physicalTileTotalForHu(after, melds), 14);
  assertWin(after, melds, lz);
});

console.log("\n=== 1. 标准自摸（无副露） ===");
check("14 张标准：四组面子 + 一对将", () => {
  const hand = T(
    "wan_1", "wan_2", "wan_3",
    "wan_4", "wan_5", "wan_6",
    "wan_7", "wan_8", "wan_9",
    "tong_1", "tong_2", "tong_3",
    "tiao_5", "tiao_5"
  );
  assert.strictEqual(physicalTileTotalForHu(hand, []), 14);
  assertWin(hand, [], "tong_5");
});

check("无杠时：用 1/2/3 收尾被 selfMoWinningTileForbidden 禁止", () => {
  const hand = T(
    "wan_1", "wan_2", "wan_3",
    "wan_4", "wan_5", "wan_6",
    "wan_7", "wan_8", "wan_9",
    "tong_2", "tong_3", "tong_4",
    "tiao_5", "tiao_5"
  );
  assert.strictEqual(selfMoWinningTileForbidden("wan_1", "tong_9", hand, []), true);
  assert.strictEqual(selfMoWinningTileForbidden("tong_4", "tong_9", hand, []), false);
});

console.log("\n=== 2. 翻牌按本牌组顺（有杠） ===");
check("翻牌二条 + 三四条 → 二三四，有杠可胡", () => {
  const lz = "tiao_2";
  const melds = [gang("wan_5")];
  const hand = T(
    "tiao_2", "tiao_3", "tiao_4",
    "tong_1", "tong_1", "tong_1",
    "tong_2", "tong_2", "tong_2",
    "wan_3", "wan_3"
  );
  assert.strictEqual(physicalTileTotalForHu(hand, melds), 14);
  assertWin(hand, melds, lz);
});

check("翻牌三饼 + 四五饼 → 三四五，有杠可胡", () => {
  const lz = "tong_3";
  const melds = [gang("wan_9")];
  const hand = T(
    "tong_3", "tong_4", "tong_5",
    "tiao_1", "tiao_1", "tiao_1",
    "tiao_6", "tiao_6", "tiao_6",
    "wan_2", "wan_2"
  );
  assertWin(hand, melds, lz);
});

check("无杠时牌型可拆，但三饼收尾仍被禁止", () => {
  const lz = "tong_3";
  const hand = T(
    "tong_3", "tong_4", "tong_5",
    "wan_1", "wan_2", "wan_3",
    "wan_4", "wan_5", "wan_6",
    "tiao_7", "tiao_7", "tiao_7",
    "wan_9", "wan_9"
  );
  assertWin(hand, [], lz);
  assert.strictEqual(selfMoWinningTileForbidden("tong_3", lz, hand, []), true);
});

console.log("\n=== 3. 禁止错误变形 ===");
check("用户案例：碰形暗杠八饼 + 余牌 + 二条七条 → 不胡", () => {
  const lz = "tiao_2";
  const melds = [pengKongHeld("tong_8")];
  // 14 张：手 11 = 第四张八饼 + 456饼 + 999饼 + 11万 + 二七条
  const hand = T(
    "tong_8",
    "tong_4", "tong_5", "tong_6",
    "tong_9", "tong_9", "tong_9",
    "wan_1", "wan_1",
    "tiao_2", "tiao_7"
  );
  assert.strictEqual(physicalTileTotalForHu(hand, melds), 14);
  assertLose(hand, melds, lz, "二条七条不成对/顺");
});

check("七条/九条不能当成翻牌二条胡", () => {
  const lz = "tiao_2";
  const melds = [gang("wan_5")];
  const hand = T(
    "tiao_7", "tiao_9",
    "tong_1", "tong_1", "tong_1",
    "tong_2", "tong_2", "tong_2",
    "wan_3", "wan_3", "wan_3"
  );
  assertLose(hand, melds, lz);
});

console.log("\n=== 4. 三张翻牌面直通胡 ===");
check("手里三张翻牌直通胡", () => {
  const lz = "tiao_2";
  const hand = T(
    "tiao_2", "tiao_2", "tiao_2",
    "wan_1", "wan_3", "wan_5",
    "wan_7", "wan_9",
    "tong_1", "tong_3", "tong_5",
    "tong_7", "tong_9",
    "tiao_9"
  );
  const r = assertWin(hand, [], lz);
  assert.strictEqual(r.gangFlower, true);
});

check("有碰形暗杠时三张翻牌仍可直通（合计 14）", () => {
  const lz = "tiao_2";
  const melds = [pengKongHeld("wan_9")];
  const hand = T(
    "wan_9",
    "tiao_2", "tiao_2", "tiao_2",
    "wan_1", "wan_3", "wan_5",
    "tong_1", "tong_3", "tong_5",
    "tong_7"
  );
  assert.strictEqual(physicalTileTotalForHu(hand, melds), 14);
  const r = assertWin(hand, melds, lz);
  assert.strictEqual(r.gangFlower, true);
});

console.log("\n=== 5. 碰/杠副露自摸 ===");
check("一碰三顺一对", () => {
  const melds = [peng("wan_1")];
  const hand = T(
    "tong_2", "tong_3", "tong_4",
    "tong_5", "tong_6", "tong_7",
    "tiao_5", "tiao_6", "tiao_7",
    "wan_9", "wan_9"
  );
  assertWin(hand, melds, "tiao_1");
});

check("明杠 + 翻牌参与", () => {
  const lz = "wan_2";
  const melds = [gang("tiao_9")];
  const hand = T(
    "wan_2", "wan_3", "wan_4",
    "tong_5", "tong_6", "tong_7",
    "tong_8", "tong_8", "tong_8",
    "wan_6", "wan_6"
  );
  assert.strictEqual(physicalTileTotalForHu(hand, melds), 14);
  const r = assertWin(hand, melds, lz);
  assert.strictEqual(huChipRateFromEach(r, melds), CHIP_HU_WITH_GANG_FROM_EACH);
});

console.log("\n=== 6. 点炮胡 ===");
check("有杠 + 手持两张炮张可点炮", () => {
  const lz = "tiao_2";
  const melds = [gang("wan_9")];
  // 明杠按 3 计时，等待手牌应为 10（14-3-1碰槽？点炮扣 2 成碰后 +1 槽）
  const hand = T(
    "tong_5", "tong_5",
    "tiao_2", "tiao_3", "tiao_4",
    "tong_1", "tong_2", "tong_3",
    "wan_7", "wan_7"
  );
  assert.strictEqual(canHuFromDiscard(hand, melds, "tong_5", lz), true);
  assert.strictEqual(canHuFromDiscardAny(hand, melds, "tong_5", lz, 1), true);
});

check("无杠不可点炮", () => {
  const lz = "tiao_2";
  const hand = T(
    "tong_5", "tong_5",
    "tiao_2",
    "wan_1", "wan_2", "wan_3",
    "tiao_4", "tiao_5", "tiao_6",
    "wan_7", "wan_7",
    "tong_1", "tong_1", "tong_1"
  );
  assert.strictEqual(paohuGangGate(hand, []), false);
  assert.strictEqual(canHuFromDiscard(hand, [], "tong_5", lz), false);
});

check("有杠但无翻牌参与 → 不可点炮", () => {
  const lz = "tiao_2";
  const melds = [gang("wan_9")];
  const hand = T(
    "tong_5", "tong_5",
    "wan_1", "wan_2", "wan_3",
    "tiao_4", "tiao_5", "tiao_6",
    "wan_7", "wan_7"
  );
  assert.strictEqual(canHuFromDiscard(hand, melds, "tong_5", lz), false);
});

check("炮张即翻牌时可点炮", () => {
  const lz = "tiao_2";
  const melds = [gang("wan_9")];
  const hand = T(
    "tiao_2", "tiao_2",
    "wan_1", "wan_2", "wan_3",
    "tong_4", "tong_5", "tong_6",
    "wan_7", "wan_7"
  );
  assert.strictEqual(canHuFromDiscard(hand, melds, "tiao_2", lz), true);
});

console.log("\n=== 7. 大明杠点炮胡 ===");
check("手持三张 + 炮张，按碰形可胡", () => {
  const lz = "tong_3";
  const hand = T(
    "wan_5", "wan_5", "wan_5",
    "wan_4", "wan_6",
    "tong_3", "tong_4", "tong_5",
    "tiao_1", "tiao_2", "tiao_3",
    "tong_9", "tong_9"
  );
  assert.strictEqual(canHuFromDiscardKong(hand, [], "wan_5", lz, 2), true);
  assert.strictEqual(canHuFromDiscardAny(hand, [], "wan_5", lz, 2), true);
});

check("手持不足三张不可大明杠点炮", () => {
  const lz = "tong_3";
  const hand = T(
    "wan_5", "wan_5",
    "tong_3", "tong_4", "tong_5",
    "tiao_1", "tiao_2", "tiao_3",
    "wan_9", "wan_9", "wan_9",
    "tong_7", "tong_7"
  );
  assert.strictEqual(canHuFromDiscardKong(hand, [], "wan_5", lz, 2), false);
});

check("大明杠点炮亦须翻牌参与", () => {
  const lz = "tong_3";
  const hand = T(
    "wan_5", "wan_5", "wan_5",
    "tiao_1", "tiao_2", "tiao_3",
    "tiao_4", "tiao_5", "tiao_6",
    "wan_9", "wan_9",
    "tong_7", "tong_7"
  );
  assert.strictEqual(canHuFromDiscardKong(hand, [], "wan_5", lz, 2), false);
});

console.log("\n=== 8. 杠语境翻牌参与 ===");
check("有杠但手牌无翻牌面 → 不胡", () => {
  const lz = "tiao_2";
  const melds = [gang("wan_5")];
  const hand = T(
    "tong_1", "tong_2", "tong_3",
    "tong_4", "tong_5", "tong_6",
    "tiao_7", "tiao_7", "tiao_7",
    "wan_9", "wan_9"
  );
  assert.strictEqual(physicalTileTotalForHu(hand, melds), 14);
  assert.strictEqual(canWin(hand, melds, lz), true);
  assert.strictEqual(canCompleteStandardHuSansLzFaceTiles(hand, melds, lz), true);
  assertLose(hand, melds, lz, "有杠但无翻牌参与");
});

check("有杠且翻牌必须参与 → 可胡", () => {
  const lz = "tiao_2";
  const melds = [gang("wan_5")];
  const hand = T(
    "tiao_2", "tiao_3", "tiao_4",
    "tong_1", "tong_2", "tong_3",
    "tong_7", "tong_7", "tong_7",
    "wan_9", "wan_9"
  );
  assertWin(hand, melds, lz);
});

console.log("\n=== 9. 亮牌 ===");
check("非 14 张不可胡", () => {
  assertLose(T("wan_1", "wan_1"), [], "tiao_2");
});

check("终局碰形暗杠亮牌不出现五张同牌", () => {
  const meldsBySeat = [[pengKongHeld("tong_8")], [], [], []];
  const hands = [
    T(
      "tong_8",
      "tong_6", "tong_7", "tong_9",
      "wan_1", "wan_1", "wan_1",
      "tiao_5", "tiao_5", "tiao_5",
      "wan_9", "wan_9"
    ),
    [],
    [],
    [],
  ];
  const viewMelds = meldsForClientView(meldsBySeat, "ended");
  assert.strictEqual(viewMelds[0][0].type, "gang");
  assert.strictEqual(viewMelds[0][0].tiles.length, 4);
  const show = handsForClientShowdown(hands, meldsBySeat);
  assert.strictEqual(show[0].filter((x) => x === "tong_8").length, 0);
});

console.log("\n=== 10. 筹码 ===");
check("普通胡 5；带杠 10", () => {
  assert.strictEqual(huChipRateFromEach({ win: true, gangFlower: false }, []), CHIP_HU_NORMAL_FROM_EACH);
  assert.strictEqual(huChipRateFromEach({ win: true, gangFlower: true }, []), CHIP_HU_WITH_GANG_FROM_EACH);
  assert.strictEqual(huChipRateFromEach({ win: true, gangFlower: false }, [gang("wan_1")]), CHIP_HU_WITH_GANG_FROM_EACH);
});

console.log("\n=== 11. 字牌收尾 ===");
check("无杠不可字牌收尾；有杠可以", () => {
  const hand = T(
    "h_1", "h_1", "h_1",
    "wan_2", "wan_3", "wan_4",
    "tong_5", "tong_6", "tong_7",
    "tiao_8", "tiao_8",
    "wan_9", "wan_9", "wan_9"
  );
  assert.strictEqual(selfMoWinningTileForbidden("h_1", "tong_3", hand, []), true);
  assert.strictEqual(selfMoWinningTileForbidden("h_1", "tong_3", hand, [gang("tiao_1")]), false);
});

console.log("\n========");
console.log(`通过 ${passed}  失败 ${failed}`);
if (failed) {
  console.log("失败用例：");
  failures.forEach((f) => console.log(" - " + f.name + ": " + f.err));
  process.exit(1);
}
console.log("全部获胜路径测试通过");
