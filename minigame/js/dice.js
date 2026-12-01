/**
 * 掷骰仪式：对齐网页版 playDiceReveal
 * 1) 若有 dealerSelect：四门轮流掷骰定庄（逐座滚动）
 * 2) 庄家再掷开牌骰，显示开哪家墙、右起第几墩
 */

function clampDie(v) {
  return Math.max(1, Math.min(6, v | 0));
}

function diceKey(d, round) {
  const ds = d && d.dealerSelect ? d.dealerSelect.dealerSeat : "x";
  return d ? [d.d1, d.d2, d.sum, d.breakSeat, d.openStacks, ds, round || 0].join("-") : "";
}

/** 骰子点位（相对骰面 0..1） */
const PIP_LAYOUT = {
  1: [[0.5, 0.5]],
  2: [[0.28, 0.28], [0.72, 0.72]],
  3: [[0.28, 0.28], [0.5, 0.5], [0.72, 0.72]],
  4: [[0.28, 0.28], [0.72, 0.28], [0.28, 0.72], [0.72, 0.72]],
  5: [[0.28, 0.28], [0.72, 0.28], [0.5, 0.5], [0.28, 0.72], [0.72, 0.72]],
  6: [[0.28, 0.28], [0.72, 0.28], [0.28, 0.5], [0.72, 0.5], [0.28, 0.72], [0.72, 0.72]]
};

function drawDie(ctx, x, y, size, value, rolling, t) {
  const v = clampDie(value);
  const r = Math.max(6, size * 0.18);
  ctx.save();
  if (rolling) {
    const ang = Math.sin((t || 0) / 40) * 0.35;
    ctx.translate(x + size / 2, y + size / 2);
    ctx.rotate(ang);
    ctx.translate(-(x + size / 2), -(y + size / 2));
  }
  // depth
  ctx.fillStyle = "#8a6f48";
  roundRect(ctx, x + 2, y + 3, size, size, r);
  ctx.fill();
  const grd = ctx.createLinearGradient(x, y, x + size, y + size);
  grd.addColorStop(0, "#fffef8");
  grd.addColorStop(0.55, "#e8dcc0");
  grd.addColorStop(1, "#d4c09a");
  roundRect(ctx, x, y, size, size, r);
  ctx.fillStyle = grd;
  ctx.fill();
  ctx.strokeStyle = "#b89868";
  ctx.lineWidth = 1.5;
  ctx.stroke();
  // gloss
  ctx.fillStyle = "rgba(255,255,255,.45)";
  roundRect(ctx, x + 3, y + 3, size * 0.55, size * 0.28, r);
  ctx.fill();
  // pips
  const pips = PIP_LAYOUT[v] || PIP_LAYOUT[1];
  const pr = Math.max(2.5, size * 0.09);
  for (let i = 0; i < pips.length; i++) {
    const px = x + pips[i][0] * size;
    const py = y + pips[i][1] * size;
    ctx.beginPath();
    ctx.arc(px, py, pr, 0, Math.PI * 2);
    ctx.fillStyle = "#2a1c0e";
    ctx.fill();
  }
  ctx.restore();
}

function roundRect(ctx, x, y, w, h, r) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

/** 按像素宽度换行，避免截断成难看碎片 */
function wrapText(ctx, text, maxWidth) {
  const src = String(text || "").trim();
  if (!src) return [];
  const lines = [];
  let line = "";
  for (let i = 0; i < src.length; i++) {
    const ch = src.charAt(i);
    const trial = line + ch;
    if (line && ctx.measureText(trial).width > maxWidth) {
      lines.push(line);
      line = ch;
    } else {
      line = trial;
    }
  }
  if (line) lines.push(line);
  return lines.slice(0, 3);
}

function createDiceCeremony(api) {
  const S = {
    lock: false,
    dice: null,
    title: "",
    desc: "",
    sumText: "",
    showOpen: false,
    openA: 1,
    openB: 1,
    openRolling: false,
    rows: [], // {seat,name,view,d1,d2,sum,showA,showB,pts,active,done,win,rolling}
    timers: [],
    faceTimer: null,
    hideTimer: null,
    startedKey: "",
    now: 0
  };

  function clearTimers() {
    for (let i = 0; i < S.timers.length; i++) clearTimeout(S.timers[i]);
    S.timers = [];
    if (S.faceTimer) {
      clearInterval(S.faceTimer);
      S.faceTimer = null;
    }
    if (S.hideTimer) {
      clearTimeout(S.hideTimer);
      S.hideTimer = null;
    }
  }

  function later(fn, ms) {
    const id = setTimeout(fn, ms);
    S.timers.push(id);
    return id;
  }

  function finish() {
    S.hideTimer = setTimeout(() => {
      S.lock = false;
      S.dice = null;
      S.rows = [];
      S.showOpen = false;
      S.openRolling = false;
      S.sumText = "";
      if (typeof api.onDone === "function") api.onDone();
    }, 900);
  }

  function rollOpenDice(dice) {
    S.title = "庄家掷骰开牌";
    S.desc = "庄家掷骰，确定开牌位置";
    S.showOpen = true;
    S.sumText = "掷骰中…";
    S.openRolling = true;
    if (S.faceTimer) clearInterval(S.faceTimer);
    S.faceTimer = setInterval(() => {
      S.openA = 1 + Math.floor(Math.random() * 6);
      S.openB = 1 + Math.floor(Math.random() * 6);
      S.now = Date.now();
    }, 90);
    later(() => {
      if (S.faceTimer) {
        clearInterval(S.faceTimer);
        S.faceTimer = null;
      }
      S.openA = clampDie(dice.d1);
      S.openB = clampDie(dice.d2);
      S.openRolling = false;
      S.sumText = dice.d1 + " + " + dice.d2 + " = " + dice.sum;
      const role = api.seatRoleFromDealer(dice.breakSeat);
      const view = api.seatViewName(dice.breakSeat);
      S.desc = "开 " + role + "（" + view + "）· 右起第 " + dice.openStacks + " 墩";
      if (typeof api.speakEvent === "function") {
        api.speakEvent("掷骰 " + dice.sum + " 点，" + role + "开牌");
      }
      finish();
    }, 1000);
  }

  function playDealerThenOpen(dice) {
    const ds = dice.dealerSelect;
    S.title = "四门掷骰定庄";
    S.desc = "点数大者坐庄";
    S.showOpen = false;
    S.rows = [];
    for (let i = 0; i < 4; i++) {
      const r = ds.rolls[i];
      if (!r) continue;
      S.rows.push({
        seat: r.seat,
        name: api.seatAbsName(r.seat),
        view: api.seatViewName(r.seat),
        d1: r.d1,
        d2: r.d2,
        sum: r.sum,
        showA: 1,
        showB: 1,
        pts: "--",
        active: false,
        done: false,
        win: false,
        rolling: false
      });
    }
    let idx = 0;
    function nextSeat() {
      if (idx >= S.rows.length) {
        for (let i = 0; i < S.rows.length; i++) {
          if (S.rows[i].seat === ds.dealerSeat) S.rows[i].win = true;
        }
        const dealerName = api.seatAbsName(ds.dealerSeat);
        S.desc = dealerName + " 坐庄，准备开牌";
        if (typeof api.speakEvent === "function") api.speakEvent(dealerName + "坐庄");
        later(() => rollOpenDice(dice), 700);
        return;
      }
      const cur = S.rows[idx];
      for (let j = 0; j < S.rows.length; j++) S.rows[j].active = false;
      cur.active = true;
      cur.pts = "…";
      S.desc = cur.name + "（" + cur.view + "）掷骰中";
      S.openRolling = false;
      if (S.faceTimer) clearInterval(S.faceTimer);
      cur.rolling = true;
      S.faceTimer = setInterval(() => {
        cur.showA = 1 + Math.floor(Math.random() * 6);
        cur.showB = 1 + Math.floor(Math.random() * 6);
        S.now = Date.now();
      }, 90);
      later(() => {
        if (S.faceTimer) {
          clearInterval(S.faceTimer);
          S.faceTimer = null;
        }
        cur.showA = clampDie(cur.d1);
        cur.showB = clampDie(cur.d2);
        cur.rolling = false;
        cur.pts = String(cur.sum);
        cur.done = true;
        cur.active = false;
        idx += 1;
        later(nextSeat, 280);
      }, 900);
    }
    nextSeat();
  }

  function start(dice, round) {
    if (!dice) return;
    const key = diceKey(dice, round);
    if (key && key === S.startedKey && S.lock) return;
    clearTimers();
    S.startedKey = key;
    S.lock = true;
    S.dice = dice;
    S.sumText = "";
    S.showOpen = false;
    S.rows = [];
    const ds = dice.dealerSelect;
    if (!ds || !ds.rolls) {
      rollOpenDice(dice);
      return;
    }
    playDealerThenOpen(dice);
  }

  function draw(ctx, W, H) {
    if (!S.lock) return;
    S.now = Date.now();
    ctx.fillStyle = "rgba(0,0,0,.72)";
    ctx.fillRect(0, 0, W, H);

    const hasRows = S.rows && S.rows.length > 0;
    const rowH = hasRows ? (S.showOpen ? 36 : 42) : 0;
    const rowGap = hasRows ? 6 : 0;
    const rowsBlock = hasRows ? S.rows.length * (rowH + rowGap) - rowGap : 0;
    const openBlock = S.showOpen ? 110 : 0;
    const descBand = 52;
    const topPad = 44;
    const midGap = 12;
    const needH = topPad + rowsBlock + (hasRows && S.showOpen ? midGap : 0) + openBlock + descBand + 16;
    const pw = Math.min(420, W - 32);
    const ph = Math.min(H - 24, Math.max(S.showOpen && !hasRows ? 220 : 280, needH));
    const px = (W - pw) / 2;
    const py = (H - ph) / 2;

    roundRect(ctx, px + 3, py + 5, pw, ph, 18);
    ctx.fillStyle = "rgba(0,0,0,.4)";
    ctx.fill();
    roundRect(ctx, px, py, pw, ph, 18);
    const bg = ctx.createLinearGradient(px, py, px, py + ph);
    bg.addColorStop(0, "#2a563a");
    bg.addColorStop(0.55, "#163828");
    bg.addColorStop(1, "#0c2418");
    ctx.fillStyle = bg;
    ctx.fill();
    ctx.strokeStyle = "rgba(232,184,75,.55)";
    ctx.lineWidth = 1.8;
    ctx.stroke();

    ctx.fillStyle = "#ffe7a8";
    ctx.font = "bold 18px sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(S.title || "掷骰", px + pw / 2, py + 26);

    let y = py + topPad;
    const contentBottom = py + ph - descBand - 8;

    for (let i = 0; i < S.rows.length; i++) {
      const row = S.rows[i];
      const rh = rowH;
      const rx = px + 16;
      const rw = pw - 32;
      if (y + rh > contentBottom) break;
      roundRect(ctx, rx, y, rw, rh, 9);
      if (row.win) ctx.fillStyle = "rgba(232,184,75,.24)";
      else if (row.active) ctx.fillStyle = "rgba(80,140,200,.22)";
      else ctx.fillStyle = "rgba(255,255,255,.06)";
      ctx.fill();
      ctx.strokeStyle = row.win
        ? "rgba(232,184,75,.55)"
        : row.active
          ? "rgba(126,195,255,.45)"
          : "rgba(255,255,255,.08)";
      ctx.lineWidth = 1;
      ctx.stroke();

      const label = row.name + "·" + row.view;
      ctx.fillStyle = "#f5e6c8";
      ctx.font = "bold 12px sans-serif";
      ctx.textAlign = "left";
      ctx.fillText(label, rx + 10, y + rh / 2);

      const ds = Math.min(26, rh - 8);
      drawDie(ctx, rx + rw - 112, y + (rh - ds) / 2, ds, row.showA, row.rolling, S.now);
      drawDie(ctx, rx + rw - 80, y + (rh - ds) / 2, ds, row.showB, row.rolling, S.now);

      ctx.fillStyle = "#ffd27a";
      ctx.font = "bold 14px sans-serif";
      ctx.textAlign = "right";
      ctx.fillText(row.pts, rx + rw - 10, y + rh / 2);
      y += rh + rowGap;
    }

    if (S.showOpen) {
      y = Math.min(y + (hasRows ? midGap : 4), contentBottom - 100);
      const ds = 52;
      const dx = px + pw / 2 - ds - 10;
      const dy = y;
      drawDie(ctx, dx, dy, ds, S.openA, S.openRolling, S.now);
      drawDie(ctx, dx + ds + 20, dy, ds, S.openB, S.openRolling, S.now);
      ctx.fillStyle = "#ffd27a";
      ctx.font = "bold 18px sans-serif";
      ctx.textAlign = "center";
      ctx.fillText(S.sumText || "--", px + pw / 2, dy + ds + 18);
    }

    // 底部说明带：独立区域，规范换行，不再挤在内容上
    const bandY = py + ph - descBand;
    roundRect(ctx, px + 12, bandY, pw - 24, descBand - 10, 10);
    ctx.fillStyle = "rgba(0,0,0,.28)";
    ctx.fill();
    ctx.fillStyle = "#e8dcc0";
    ctx.font = "13px sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const lines = wrapText(ctx, S.desc || "", pw - 48);
    const lineH = 17;
    const textBlockH = Math.max(lineH, lines.length * lineH);
    const textTop = bandY + (descBand - 10 - textBlockH) / 2 + lineH / 2;
    for (let i = 0; i < lines.length; i++) {
      ctx.fillText(lines[i], px + pw / 2, textTop + i * lineH);
    }
  }

  function chipText(g) {
    if (!g || !g.dice || g.phase === "lobby" || S.lock) return "";
    const d = g.dice;
    return (
      "庄" +
      api.seatViewName(g.dealer || 0) +
      " · 开" +
      d.d1 +
      "+" +
      d.d2 +
      "=" +
      d.sum +
      " · " +
      api.seatRoleFromDealer(d.breakSeat) +
      "右" +
      d.openStacks +
      "墩"
    );
  }

  return {
    get lock() {
      return S.lock;
    },
    diceKey,
    start,
    draw,
    chipText,
    stop() {
      clearTimers();
      S.lock = false;
      S.dice = null;
    }
  };
}

module.exports = { createDiceCeremony, diceKey, drawDie };
