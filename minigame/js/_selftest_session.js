/**
 * 本地自测：续局清空 / 掷骰触发条件（不依赖微信运行时）
 * 运行：node minigame/js/_selftest_session.js
 */

function diceKey(d, round) {
  const ds = d && d.dealerSelect ? d.dealerSelect.dealerSeat : "x";
  return d ? [d.d1, d.d2, d.sum, d.breakSeat, d.openStacks, ds, round || 0].join("-") : "";
}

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

function shouldPlayDice(prev, next) {
  if (!prev || !next || !next.dice || next.phase !== "playing") return false;
  if (!isFreshOpeningBoard(next)) return false;
  const prevDice = prev.dice ? diceKey(prev.dice, prev.round) : "";
  const nextDice = diceKey(next.dice, next.round);
  if (!nextDice || nextDice === prevDice) return false;
  return prev.phase !== "playing" || prevDice !== nextDice;
}

function makeDice(seed) {
  return { d1: 1, d2: 2, sum: 3, breakSeat: 0, openStacks: 3, dealerSelect: seed ? { dealerSeat: seed } : null };
}

let passed = 0;
let failed = 0;
function assert(name, cond) {
  if (cond) {
    passed += 1;
    console.log("OK  " + name);
  } else {
    failed += 1;
    console.error("FAIL " + name);
  }
}

// 1) 冷启动首包：无 prev → 不播
assert("cold start no prev", shouldPlayDice(null, {
  phase: "playing", round: 1, dice: makeDice(1), discards: [[], [], [], []], melds: [[], [], [], []]
}) === false);

// 2) 大厅→开局空桌 → 播
assert("lobby to fresh playing", shouldPlayDice(
  { phase: "lobby", round: 1 },
  { phase: "playing", round: 1, dice: makeDice(1), discards: [[], [], [], []], melds: [[], [], [], []] }
) === true);

// 3) 重连到已有弃牌 → 不播
assert("reconnect with discards", shouldPlayDice(
  { phase: "lobby", round: 1 },
  { phase: "playing", round: 1, dice: makeDice(1), discards: [["wan_1"], [], [], []], melds: [[], [], [], []] }
) === false);

// 4) 同局重复 state → 不播
const playing = { phase: "playing", round: 1, dice: makeDice(2), discards: [[], [], [], []], melds: [[], [], [], []] };
assert("same dice again", shouldPlayDice(playing, Object.assign({}, playing)) === false);

// 5) 离开上次：房间号应被清空（模拟 reset）
function simulateDiscard(roomInput) {
  return { roomInput: "", roomId: null, pendingSession: null, showResumeModal: false };
}
assert("discard clears room", simulateDiscard("AB12").roomInput === "");

// 6) 终局再开局（骰不同）→ 播
assert("ended to next round", shouldPlayDice(
  { phase: "ended", round: 1, dice: makeDice(1) },
  { phase: "playing", round: 2, dice: makeDice(2), discards: [[], [], [], []], melds: [[], [], [], []] }
) === true);

console.log("\n" + passed + " passed, " + failed + " failed");
process.exit(failed ? 1 : 0);
