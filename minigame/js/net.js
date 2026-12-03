const config = require("./config");

function createNet(handlers) {
  const H = handlers || {};
  const net = {
    sock: null,
    connected: false,
    connecting: false,
    reconnectAttempt: 0,
    reconnectTimer: null,
    heartbeatTimer: null,
    lastPongAt: 0,
    pending: [],
    manualClose: false,
    connectSeq: 0
  };

  function emit(type, payload) {
    if (typeof H[type] === "function") H[type](payload);
  }

  function clearReconnect() {
    if (net.reconnectTimer) {
      clearTimeout(net.reconnectTimer);
      net.reconnectTimer = null;
    }
  }

  function stopHeartbeat() {
    if (net.heartbeatTimer) {
      clearInterval(net.heartbeatTimer);
      net.heartbeatTimer = null;
    }
  }

  function startHeartbeat() {
    stopHeartbeat();
    net.lastPongAt = Date.now();
    net.heartbeatTimer = setInterval(() => {
      if (!net.connected || !net.sock) return;
      if (Date.now() - net.lastPongAt > 45000) {
        try { net.sock.close(); } catch (_e) {}
        return;
      }
      send("ping", { t: Date.now() });
    }, 15000);
  }

  function scheduleReconnect(reason) {
    if (net.manualClose || net.reconnectTimer) return;
    const delay = Math.min(12000, Math.floor(600 * Math.pow(1.55, net.reconnectAttempt || 0)));
    net.reconnectAttempt = (net.reconnectAttempt || 0) + 1;
    emit("status", (reason || "断开") + "，" + Math.round(delay / 100) / 10 + "s 后重连");
    net.reconnectTimer = setTimeout(() => {
      net.reconnectTimer = null;
      connect(true);
    }, delay);
  }

  function flushPending() {
    if (!net.connected) return;
    const q = net.pending.slice();
    net.pending = [];
    for (let i = 0; i < q.length; i++) {
      try { net.sock.send({ data: JSON.stringify(q[i]) }); } catch (_e) {}
    }
  }

  function bindSocket(sock, seq) {
    net.sock = sock;

    sock.onOpen(() => {
      if (net.connectSeq !== seq || net.sock !== sock) return;
      net.connecting = false;
      net.connected = true;
      net.reconnectAttempt = 0;
      emit("status", config.USE_CLOUD ? "云托管已连接" : "已连接");
      startHeartbeat();
      flushPending();
      emit("open");
    });

    sock.onClose(() => {
      if (net.connectSeq !== seq || net.sock !== sock) return;
      net.connecting = false;
      net.connected = false;
      stopHeartbeat();
      net.sock = null;
      if (net.manualClose) {
        emit("status", "已断开");
        return;
      }
      scheduleReconnect("连接断开");
      emit("close");
    });

    sock.onError(() => {
      if (net.connectSeq !== seq || net.sock !== sock) return;
      emit("status", "连接异常");
    });

    sock.onMessage((res) => {
      if (net.connectSeq !== seq || net.sock !== sock) return;
      let m;
      try {
        m = JSON.parse(res.data);
      } catch (_e) {
        return;
      }
      if (m.type === "pong") {
        net.lastPongAt = Date.now();
        return;
      }
      emit("message", m);
    });
  }

  function send(type, payload) {
    const msg = { type, payload: payload || {} };
    if (!net.connected || !net.sock) {
      if (type === "createRoom" || type === "joinRoom" || type === "startGame" || type === "reconnect") {
        net.pending.push(msg);
        connect(true);
        return;
      }
      emit("status", "未连接，正在重连…");
      scheduleReconnect("未连接");
      return;
    }
    try {
      net.sock.send({ data: JSON.stringify(msg) });
    } catch (_e) {
      scheduleReconnect("发送失败");
    }
  }

  function connectDirect(seq) {
    const sock = wx.connectSocket({
      url: config.WS_URL
    });
    bindSocket(sock, seq);
  }

  function connectCloud(seq) {
    if (!wx.cloud || typeof wx.cloud.connectContainer !== "function") {
      emit("status", "云托管 API 不可用，请升级基础库");
      net.connecting = false;
      scheduleReconnect("云 API 不可用");
      return;
    }
    const req = wx.cloud.connectContainer({
      config: { env: config.CLOUD_ENV },
      service: config.CLOUD_SERVICE,
      path: config.CLOUD_WS_PATH || "/"
    });
    const finish = (res) => {
      if (net.connectSeq !== seq) return;
      const sock = res && res.socketTask;
      if (!sock) {
        net.connecting = false;
        emit("status", "云托管连接失败");
        scheduleReconnect("无 socketTask");
        return;
      }
      bindSocket(sock, seq);
    };
    if (req && typeof req.then === "function") {
      req.then(finish).catch((err) => {
        if (net.connectSeq !== seq) return;
        net.connecting = false;
        console.warn("[cloud] connectContainer fail", err);
        emit("status", "云托管连接失败");
        scheduleReconnect("connectContainer 失败");
      });
      return;
    }
    // 兼容回调风格（若基础库未返回 Promise）
    finish(req);
  }

  function connect(force) {
    if (!force && net.sock && (net.connected || net.connecting)) return;
    clearReconnect();
    net.manualClose = false;
    if (net.sock) {
      try { net.sock.close(); } catch (_e) {}
      net.sock = null;
    }
    net.connecting = true;
    net.connected = false;
    net.connectSeq += 1;
    const seq = net.connectSeq;
    emit("status", config.USE_CLOUD ? "连接云托管…" : "连接中…");
    if (config.USE_CLOUD) connectCloud(seq);
    else connectDirect(seq);
  }

  function close() {
    net.manualClose = true;
    clearReconnect();
    stopHeartbeat();
    if (net.sock) {
      try { net.sock.close(); } catch (_e) {}
      net.sock = null;
    }
    net.connected = false;
  }

  return { connect, send, close, get connected() { return net.connected; } };
}

module.exports = { createNet };
