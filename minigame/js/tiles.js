const config = require("./config");

function st(t) { return String(t).split("_")[0]; }
function nm(t) { return parseInt(String(t).split("_")[1], 10); }
function ih(t) { return String(t).charAt(0) === "h"; }

function dp(t) {
  if (!t) return "";
  if (ih(t)) return ["东", "南", "西", "北", "中", "发", "白"][nm(t) - 1];
  return nm(t) + ({ wan: "万", tong: "筒", tiao: "条" }[st(t)] || "");
}

function tileAtlasKey(t) {
  if (ih(t)) return ["Ton", "Nan", "Shaa", "Pei", "Chun", "Hatsu", "Haku"][nm(t) - 1];
  const u = st(t);
  const n = nm(t);
  const pref = u === "wan" ? "Man" : u === "tong" ? "Pin" : u === "tiao" ? "Sou" : null;
  return pref ? pref + n : "";
}

function roundRectPath(ctx, x, y, w, h, r) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

const T = {
  img: null,
  ready: false,
  load(cb) {
    const img = wx.createImage();
    img.onload = () => {
      T.img = img;
      T.ready = true;
      if (cb) cb(null);
    };
    img.onerror = (e) => {
      T.ready = false;
      if (cb) cb(e || new Error("atlas load fail"));
    };
    img.src = config.ATLAS.path;
  },
  /** 正面牌：仿网页 3D 厚边 */
  drawFace(ctx, tileId, x, y, w, h, opts) {
    const o = opts || {};
    const r = Math.max(3, Math.round(w * 0.12));
    const depth = Math.max(2, Math.round(h * 0.06));
    ctx.save();
    // shadow / thickness
    ctx.fillStyle = "rgba(0,0,0,.28)";
    roundRectPath(ctx, x + 1, y + depth + 1, w, h, r);
    ctx.fill();
    ctx.fillStyle = "#8a6f48";
    roundRectPath(ctx, x, y + depth, w, h, r);
    ctx.fill();
    // body
    const grd = ctx.createLinearGradient(x, y, x + w, y + h);
    grd.addColorStop(0, "#fffef9");
    grd.addColorStop(0.45, "#f6ebd4");
    grd.addColorStop(1, "#e8d6b4");
    roundRectPath(ctx, x, y, w, h, r);
    ctx.fillStyle = grd;
    ctx.fill();
    ctx.strokeStyle = o.lz ? "#e8b84b" : (o.selected ? "#ffd84d" : "#d0b888");
    ctx.lineWidth = o.selected || o.lz ? 2 : 1.2;
    ctx.stroke();
    if (o.selected) {
      ctx.shadowColor = "rgba(255,216,77,.85)";
      ctx.shadowBlur = 10;
      ctx.stroke();
      ctx.shadowBlur = 0;
    }
    // face art inset
    const inset = Math.max(2, Math.round(w * 0.08));
    const fx = x + inset;
    const fy = y + inset;
    const fw = w - inset * 2;
    const fh = h - inset * 2 - Math.max(1, depth * 0.2);
    const key = tileAtlasKey(tileId);
    const cell = key && config.ATLAS.map[key];
    if (T.img && cell) {
      const tw = config.ATLAS.tw;
      const th = config.ATLAS.th;
      ctx.drawImage(T.img, cell.c * tw, cell.r * th, tw, th, fx, fy, fw, fh);
    } else {
      ctx.fillStyle = "#f7efe0";
      ctx.fillRect(fx, fy, fw, fh);
      ctx.fillStyle = "#3f2e18";
      ctx.font = "bold " + Math.max(9, Math.floor(fh * 0.42)) + "px sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(dp(tileId), fx + fw / 2, fy + fh / 2);
    }
    // gloss
    ctx.fillStyle = "rgba(255,255,255,.28)";
    roundRectPath(ctx, x + 2, y + 2, w * 0.55, h * 0.22, r);
    ctx.fill();
    ctx.restore();
  },
  /** 牌背 */
  drawBack(ctx, x, y, w, h, rot) {
    ctx.save();
    if (rot) {
      ctx.translate(x + w / 2, y + h / 2);
      ctx.rotate(rot);
      x = -w / 2;
      y = -h / 2;
    }
    const r = Math.max(2, Math.round(w * 0.12));
    roundRectPath(ctx, x + 1, y + 2, w, h, r);
    ctx.fillStyle = "rgba(0,0,0,.25)";
    ctx.fill();
    const grd = ctx.createLinearGradient(x, y, x + w, y + h);
    grd.addColorStop(0, "#34965c");
    grd.addColorStop(0.55, "#1f6844");
    grd.addColorStop(1, "#123f2a");
    roundRectPath(ctx, x, y, w, h, r);
    ctx.fillStyle = grd;
    ctx.fill();
    ctx.strokeStyle = "#56b878";
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = "rgba(255,255,255,.18)";
    roundRectPath(ctx, x + 2, y + 2, w * 0.5, h * 0.25, r);
    ctx.fill();
    ctx.restore();
  }
};

module.exports = { st, nm, ih, dp, tileAtlasKey, T, roundRectPath };
