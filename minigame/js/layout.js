/** 横屏牌桌量尺：顶栏 / 侧栏 / 手牌区 / 底栏分区更均衡 */
function computeLayout(W, H) {
  const short = Math.min(W, H);
  const tall = Math.max(W, H);
  const landscape = W >= H;
  const topbarH = Math.max(38, Math.min(48, Math.round(H * 0.085)));
  const actH = Math.max(56, Math.min(68, Math.round(H * 0.125)));
  const side = Math.max(64, Math.min(landscape ? 112 : 76, Math.round(W * 0.13)));
  const bottomH = Math.max(96, Math.min(132, Math.round(H * 0.255)));
  const pad = Math.max(6, Math.round(short * 0.012));
  const tableInset = Math.max(10, Math.round(short * 0.02));
  const tileW = Math.max(22, Math.min(38, Math.round(short * 0.052)));
  const tileH = Math.round(tileW * (27 / 19));
  const handTileW = Math.max(tileW, Math.min(46, Math.round((W - side * 0.3) / 15.5)));
  const handTileH = Math.round(handTileW * (27 / 19));
  const meldW = Math.max(13, Math.round(tileW * 0.52));
  const meldH = Math.round(meldW * (27 / 19));
  const dptW = Math.max(15, Math.min(26, Math.round(tileW * 0.7)));
  const dptH = Math.round(dptW * (27 / 19));
  const aiW = Math.max(11, Math.round(tileW * 0.44));
  const aiH = Math.round(aiW * (27 / 19));
  const uiFs = Math.max(11, Math.min(13, Math.round(short * 0.027)));

  // 对家区略增高，避免手牌/副露挤进中央牌河被桌面盖住
  const midH = Math.max(80, H - topbarH - actH - bottomH);
  const topSeatH = Math.max(64, Math.min(Math.round(midH * 0.34), Math.round(H * 0.22)));
  const areas = {
    topbar: { x: 0, y: 0, w: W, h: topbarH },
    left: { x: 0, y: topbarH, w: side, h: H - topbarH - actH },
    right: { x: W - side, y: topbarH, w: side, h: H - topbarH - actH },
    top: { x: side, y: topbarH, w: W - side * 2, h: topSeatH },
    bottom: {
      x: side,
      y: H - actH - bottomH,
      w: W - side * 2,
      h: bottomH
    },
    center: {
      x: side,
      y: topbarH + topSeatH,
      w: W - side * 2,
      h: 0
    },
    actions: { x: 0, y: H - actH, w: W, h: actH }
  };
  areas.center.h = areas.bottom.y - areas.center.y;
  areas.table = {
    x: tableInset,
    y: topbarH + pad,
    w: W - tableInset * 2,
    h: H - topbarH - actH - pad * 2
  };

  return {
    W, H, landscape, topbarH, actH, side, bottomH, pad, tableInset,
    tileW, tileH, handTileW, handTileH, meldW, meldH, dptW, dptH, aiW, aiH, uiFs,
    areas, short, tall
  };
}

module.exports = { computeLayout };
