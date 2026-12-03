const config = require("./js/config");

function initCloud() {
  if (!wx.cloud) {
    console.warn("[cloud] wx.cloud 不可用，请检查基础库版本");
    return false;
  }
  try {
    wx.cloud.init({
      env: config.CLOUD_ENV,
      traceUser: true
    });
    console.log("[cloud] init env=", config.CLOUD_ENV);
    return true;
  } catch (e) {
    console.warn("[cloud] init failed", e);
    return false;
  }
}

initCloud();
require("./js/main");
