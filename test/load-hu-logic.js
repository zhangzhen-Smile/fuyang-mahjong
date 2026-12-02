/**
 * 从 server.js 抽取胡牌相关纯函数，供测试加载（不启动 HTTP/WS）。
 */
const fs = require("fs");
const path = require("path");
const Module = require("module");

const serverPath = path.join(__dirname, "..", "server.js");
const src = fs.readFileSync(serverPath, "utf8");
const start = src.indexOf("const CHIP_HU_NORMAL_FROM_EACH = 5;");
const end = src.indexOf("\nfunction makeRoomId(");
if (start < 0 || end < 0) {
  throw new Error("无法从 server.js 定位胡牌逻辑片段");
}

const body = src.slice(start, end);
const wrapped =
  body +
  "\nmodule.exports = {\n" +
  "  AT,\n" +
  "  evalHu,\n" +
  "  canWin,\n" +
  "  canHuFromDiscard,\n" +
  "  canHuFromDiscardKong,\n" +
  "  canHuFromDiscardAny,\n" +
  "  selfMoWinningTileForbidden,\n" +
  "  physicalTileTotalForHu,\n" +
  "  handTilesForStandardHu,\n" +
  "  handsForClientShowdown,\n" +
  "  meldsForClientView,\n" +
  "  huChipRateFromEach,\n" +
  "  paohuGangGate,\n" +
  "  hasKong,\n" +
  "  hasHiddenKongCondition,\n" +
  "  hasGangContextForZimoFlipRule,\n" +
  "  canCompleteStandardHuSansLzFaceTiles,\n" +
  "  evalHuGangFlowerQuadBranch,\n" +
  "  CHIP_HU_NORMAL_FROM_EACH,\n" +
  "  CHIP_HU_WITH_GANG_FROM_EACH\n" +
  "};\n";

const m = new Module(serverPath);
m.filename = serverPath;
m.paths = Module._nodeModulePaths(path.dirname(serverPath));
m._compile(wrapped, serverPath + ":hu-logic");
module.exports = m.exports;
