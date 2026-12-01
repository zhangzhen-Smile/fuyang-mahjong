const config = require("./config");

function createNet(handlers) {
  const H = handlers || {};
  const net = {
    sock: null,
    connected: false,
    reconnectAttempt: 0,
    reconnectTimer: null,
    heartbeatTimer: null,
    lastPongAt: 0,
    pending: [],
    manualClose: false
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
    emit("status", "连接中…");
    const sock = wx.connectSocket({
      url: config.WS_URL
    });
    net.sock = sock;

    sock.onOpen(() => {
      if (net.sock !== sock) return;
      net.connecting = false;
      net.connected = true;
      net.reconnectAttempt = 0;
      emit("status", "已连接");
      startHeartbeat();
      flushPending();
      emit("open");
    });

    sock.onClose(() => {
      if (net.sock !== sock) return;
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
      if (net.sock !== sock) return;
      emit("status", "连接异常");
    });

    sock.onMessage((res) => {
      if (net.sock !== sock) return;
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
