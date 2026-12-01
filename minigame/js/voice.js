/**
 * 语音播报（对齐网页 speechSynthesis 行为）
 * 小游戏无 Web Speech API，使用在线 TTS 音频 + InnerAudioContext。
 * 真机需在后台配置 downloadFile 合法域名：dict.youdao.com
 */

const STORAGE_KEY = "fy_mj_voice_on";

function createVoice() {
  let enabled = true;
  let unlocked = false;
  let audio = null;
  let queue = [];
  let playing = false;

  try {
    const v = wx.getStorageSync(STORAGE_KEY);
    if (v === false || v === "0" || v === 0) enabled = false;
  } catch (_e) {}

  function ensureAudio() {
    if (audio) return audio;
    audio = wx.createInnerAudioContext();
    audio.obeyMuteSwitch = false;
    audio.onEnded(() => {
      playing = false;
      pump();
    });
    audio.onStop(() => {
      playing = false;
      pump();
    });
    audio.onError(() => {
      playing = false;
      pump();
    });
    return audio;
  }

  function ttsUrl(text) {
    // 有道词典朗读（中文）
    return (
      "https://dict.youdao.com/dictvoice?le=zh&audio=" +
      encodeURIComponent(String(text || "").slice(0, 40))
    );
  }

  function pump() {
    if (!enabled || !unlocked || playing) return;
    if (!queue.length) return;
    const text = queue.shift();
    if (!text) {
      pump();
      return;
    }
    playing = true;
    try {
      const a = ensureAudio();
      a.stop();
      a.src = ttsUrl(text);
      a.play();
    } catch (_e) {
      playing = false;
      pump();
    }
  }

  function speakText(txt) {
    if (!enabled || !unlocked) return;
    const t = String(txt || "").trim();
    if (!t) return;
    // 打断当前，只播最新一句（对齐网页 cancel 再 speak）
    queue = [t];
    if (playing && audio) {
      try {
        audio.stop();
      } catch (_e) {
        playing = false;
        pump();
      }
    } else {
      pump();
    }
  }

  function speakDiscard(_abs, tileName) {
    if (!tileName) return;
    speakText(tileName);
  }

  function speakEvent(msg) {
    if (!msg) return;
    if (msg.indexOf("杠上开花") >= 0) {
      speakText("杠上开花");
      return;
    }
    if (msg.indexOf("暗杠") >= 0) {
      speakText("暗杠");
      return;
    }
    if (msg.indexOf(" 杠 ") >= 0 || msg.indexOf("杠 ") >= 0) {
      speakText("杠");
      return;
    }
    if (msg.indexOf("点炮胡") >= 0 || msg.indexOf("自摸胡牌") >= 0) {
      speakText("胡");
      return;
    }
    if (msg.indexOf("碰 ") >= 0 || msg.indexOf(" 碰") >= 0) {
      speakText("碰");
      return;
    }
    if (msg.indexOf("坐庄") >= 0) {
      speakText("坐庄");
      return;
    }
    if (msg.indexOf("开牌") >= 0 || msg.indexOf("掷骰") >= 0) {
      speakText("开牌");
      return;
    }
  }

  return {
    get enabled() {
      return enabled;
    },
    setEnabled(on) {
      enabled = !!on;
      try {
        wx.setStorageSync(STORAGE_KEY, enabled);
      } catch (_e) {}
      if (!enabled) {
        queue = [];
        if (audio) {
          try {
            audio.stop();
          } catch (_e2) {}
        }
        playing = false;
      }
    },
    unlock() {
      if (unlocked) return;
      unlocked = true;
      // 首次触摸后允许播，预热空播避免部分机型拦截
      try {
        const a = ensureAudio();
        a.src = ttsUrl(" ");
        a.volume = 0;
        a.play();
        setTimeout(() => {
          try {
            a.stop();
            a.volume = 1;
          } catch (_e) {}
        }, 200);
      } catch (_e) {}
    },
    speakText,
    speakDiscard,
    speakEvent
  };
}

module.exports = { createVoice };
