const videoEl = document.getElementById('video-player');
const imageEl = document.getElementById('image-viewer');
const fsBtn = document.getElementById('fs-hint');
const subtitleLayer = document.getElementById('subtitle-layer');
const subtitleBox = document.getElementById('subtitle-box');
const subtitleMain = document.getElementById('subtitle-main');

let ws = null;
let currentFadeAnim = null;
let subtitlesEnabled = true; // 由控制台的字幕開關決定

// 判斷是否為歌詞（歌詞靠右對齊）
function isLyricsText(text) {
  if (!text) return false;
  return /^[♪♫]|(?:[♪♫]|【歌詞?】|\[歌詞?\]|（唱|歌詞?）|\(唱|歌詞?\))/.test(text);
}

// Fullscreen Toggle
fsBtn.addEventListener('click', () => {
  if (!document.fullscreenElement) {
    document.documentElement.requestFullscreen().catch(() => {});
  } else {
    document.exitFullscreen().catch(() => {});
  }
});

function connectWebSocket() {
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  const wsUrl = `${protocol}//${window.location.host}`;
  ws = new WebSocket(wsUrl);

  ws.onopen = () => {
    console.log('[Stage] WebSocket Connected');
    ws.send(JSON.stringify({ type: 'REGISTER', role: 'stage' }));
  };

  ws.onmessage = (event) => {
    try {
      const msg = JSON.parse(event.data);
      handleStageCommand(msg);
    } catch (e) {
      console.error('[Stage] Message error:', e);
    }
  };

  ws.onclose = () => {
    console.warn('[Stage] WebSocket Closed, reconnecting in 1.5s...');
    setTimeout(connectWebSocket, 1500);
  };
}

function handleStageCommand(msg) {
  switch (msg.type) {
    case 'STAGE_VIDEO_PLAY':
      playVideo(msg.src, msg.opacity ?? 1, msg.fadeInDuration ?? 0, msg.clip || null);
      break;

    case 'STAGE_IMAGE_SHOW':
      showImage(msg.src, msg.opacity ?? 1, msg.fadeInDuration ?? 0);
      break;

    case 'STAGE_FADE':
      fadeMedia(msg.targetType, msg.targetOpacity, msg.duration, msg.stopWhenDone);
      break;

    case 'STAGE_STOP':
      stopAllMedia(msg.fadeDuration ?? 0);
      break;

    case 'STAGE_PANIC':
      panicStop();
      break;

    case 'SUBTITLE_SHOW':
      showSubtitle(msg);
      break;

    case 'SUBTITLE_CLEAR':
      clearSubtitle();
      break;

    case 'SUBTITLE_ENABLE':
      subtitlesEnabled = msg.enabled !== false;
      if (!subtitlesEnabled) clearSubtitle();
      break;

    case 'SUBTITLE_STYLE':
      applySubtitleStyle(msg);
      break;
  }
}

function showSubtitle(data) {
  if (!subtitleLayer) return;
  if (!subtitlesEnabled) {
    clearSubtitle();
    return;
  }
  if (!data || !data.text) {
    clearSubtitle();
    return;
  }

  // 樣式更新
  applySubtitleStyle(data);

  // 畫面排版對齊：靠右對齊 (歌詞)、靠左對齊 (歌詞)、或預設居中
  subtitleLayer.classList.remove('align-center', 'align-right', 'align-left');
  if (data.align === 'right') {
    subtitleLayer.classList.add('align-right');
    subtitleBox.classList.add('no-bg');
  } else if (data.align === 'left') {
    subtitleLayer.classList.add('align-left');
    subtitleBox.classList.add('no-bg');
  } else {
    subtitleLayer.classList.add('align-center');
    if (data.showBg !== false) {
      subtitleBox.classList.remove('no-bg');
    }
  }

  subtitleMain.textContent = data.text || '';
  subtitleLayer.style.opacity = '1';
}

function clearSubtitle() {
  if (!subtitleLayer) return;
  subtitleLayer.style.opacity = '0';
  setTimeout(() => {
    if (subtitleLayer.style.opacity === '0') {
      subtitleMain.textContent = '';
    }
  }, 100);
}

function applySubtitleStyle(style = {}) {
  if (!subtitleLayer || !subtitleBox) return;

  if (style.position) {
    subtitleLayer.classList.remove('pos-bottom', 'pos-center', 'pos-top');
    subtitleLayer.classList.add(`pos-${style.position}`);
  }

  if (style.fontSize && subtitleMain) {
    subtitleMain.style.fontSize = `${style.fontSize}px`;
  }

  if (typeof style.showBg === 'boolean') {
    if (style.showBg) {
      subtitleBox.classList.remove('no-bg');
    } else {
      subtitleBox.classList.add('no-bg');
    }
  }
}

// =============================================================================
// 舞台畫面圖層 (交叉淡化)
// 每個視訊/圖片都是一個獨立圖層。一按 GO：新圖層淡入、舊圖層同時淡出，
// 交叉淡化從新影片第一格畫面出現的那一刻一起開始，不會中間黑一下。
// =============================================================================
const mediaContainer = videoEl.parentElement;
const NEW_LAYER_FALLBACK_MS = 1500; // 新素材遲遲出不來時，舊畫面最晚多久開始淡出
let mediaLayers = [];
let layerSeq = 0;

function reportMediaError(src, reason) {
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify({ type: 'STAGE_MEDIA_ERROR', src, reason }));
  }
}

function clampVol(v) {
  return Math.max(0, Math.min(1, v));
}

function createLayer(kind) {
  const el = document.createElement(kind === 'video' ? 'video' : 'img');
  el.className = 'media-layer';
  el.style.zIndex = '10';
  el.style.transition = 'none';
  el.style.opacity = '0';
  if (kind === 'video') {
    el.playsInline = true;
    el.preload = 'auto';
  }
  // 疊在既有畫面之上 (字幕層 z-index 較高，永遠在最上面)
  mediaContainer.appendChild(el);
  const layer = { el, kind, seq: ++layerSeq, revealed: false, dying: false, volTimer: null, removeTimer: null };
  mediaLayers.push(layer);
  return layer;
}

function destroyLayer(layer) {
  clearInterval(layer.volTimer);
  clearTimeout(layer.removeTimer);
  layer.dying = true;
  try {
    if (layer.kind === 'video') {
      layer.el.pause();
      layer.el.removeAttribute('src');
      layer.el.load();
    } else {
      layer.el.removeAttribute('src');
    }
  } catch (e) {}
  layer.el.remove();
  mediaLayers = mediaLayers.filter(l => l !== layer);
}

function rampLayerVolume(layer, target, duration) {
  if (layer.kind !== 'video') return;
  clearInterval(layer.volTimer);
  const el = layer.el;
  if (!(duration > 0)) {
    el.volume = clampVol(target);
    return;
  }
  const start = el.volume;
  const t0 = performance.now();
  layer.volTimer = setInterval(() => {
    const p = Math.min(1, (performance.now() - t0) / (duration * 1000));
    el.volume = clampVol(start + (target - start) * p);
    if (p >= 1) clearInterval(layer.volTimer);
  }, 40);
}

function setLayerOpacity(layer, target, duration) {
  const el = layer.el;
  el.style.transition = duration > 0 ? `opacity ${duration}s linear` : 'none';
  el.style.opacity = String(target);
  rampLayerVolume(layer, target > 0 ? 1 : 0, duration);
}

function fadeOutLayer(layer, duration) {
  if (layer.dying) return;
  if (!(duration > 0)) {
    destroyLayer(layer);
    return;
  }
  layer.dying = true;
  setLayerOpacity(layer, 0, duration);
  layer.removeTimer = setTimeout(() => destroyLayer(layer), duration * 1000 + 80);
}

// 淡出比 newLayer 早出現的所有畫面 (newLayer 為 null 時淡出全部)
function fadeOutOlderLayers(newLayer, duration) {
  mediaLayers.slice().forEach(l => {
    if (l === newLayer) return;
    if (newLayer && l.seq > newLayer.seq) return;
    fadeOutLayer(l, duration);
  });
}

// 新 GO 進來時，前面還沒出畫面的素材直接取消，避免晚到的畫面蓋過新的
function cancelUnrevealedLayers() {
  mediaLayers.slice().forEach(l => {
    if (!l.revealed && !l.dying) destroyLayer(l);
  });
}

function startCrossfade(layer, targetOpacity, duration) {
  if (layer.revealed || layer.dying || !mediaLayers.includes(layer)) return;
  layer.revealed = true;
  requestAnimationFrame(() => {
    if (layer.dying) return;
    setLayerOpacity(layer, targetOpacity, duration);
    fadeOutOlderLayers(layer, duration);
  });
}

// 需要把音量放大超過 100% 時才建立 (Electron 舞台視窗允許自動播放；瀏覽器沒啟動時就最多 100%)
let stageAudioCtx = null;
function getStageAudioCtx() {
  try {
    if (!stageAudioCtx) stageAudioCtx = new (window.AudioContext || window.webkitAudioContext)();
    if (stageAudioCtx.state === 'suspended') stageAudioCtx.resume().catch(() => {});
  } catch (e) { stageAudioCtx = null; }
  return stageAudioCtx;
}

function playVideo(src, targetOpacity, fadeInDuration, clip) {
  const duration = fadeInDuration > 0 ? fadeInDuration : 0;
  cancelUnrevealedLayers();
  const layer = createLayer('video');
  const el = layer.el;
  // 素材剪輯：主音量、音量線、剪頭尾、聲音淡入淡出 (由控制台傳來)
  const edit = (window.CueClip && clip) ? window.CueClip.getClipEdit({
    volume: (clip.volume ?? 1) * 100,
    trimStart: clip.trimStart,
    trimEnd: clip.trimEnd,
    clipFadeIn: clip.fadeIn,
    clipFadeOut: clip.fadeOut,
    volumeEnvelope: clip.envelope
  }) : null;
  if (edit) {
    window.CueClip.attachClipEdit(el, edit, {
      audioCtx: window.CueClip.needsBoost(edit) ? getStageAudioCtx() : null
    });
  }
  el.volume = duration > 0 ? 0 : 1;

  const reveal = () => startCrossfade(layer, targetOpacity, duration);
  el.addEventListener('playing', reveal, { once: true });
  el.addEventListener('error', () => {
    if (!layer.dying) reportMediaError(src, 'load');
  }, { once: true });
  el.src = edit ? window.CueClip.withStartFragment(src, edit) : src;
  el.play().then(reveal).catch(e => {
    console.error('[Stage] Video play failed:', e);
    if (layer.dying) return;
    if (e && e.name === 'NotAllowedError') {
      // 瀏覽器擋有聲自動播放：先靜音播放讓畫面出來，並通知控制台
      reportMediaError(src, 'autoplay');
      el.muted = true;
      el.play().then(reveal).catch(() => {});
    }
  });

  // 保險：新影片若一直出不來，舊畫面仍照常淡出 (GO 就是要停掉上一個)
  setTimeout(() => {
    if (!layer.revealed && mediaLayers.includes(layer)) {
      fadeOutOlderLayers(layer, duration);
    }
  }, NEW_LAYER_FALLBACK_MS);
}

function showImage(src, targetOpacity, fadeInDuration) {
  const duration = fadeInDuration > 0 ? fadeInDuration : 0;
  cancelUnrevealedLayers();

  // 純黑圖檔或黑幕指令：所有畫面淡出到黑
  let decoded = src;
  try { decoded = decodeURIComponent(src); } catch (e) {}
  const isBlackout = decoded.includes('黑色') || decoded.includes('黑幕') || decoded.toLowerCase().includes('black');
  if (isBlackout) {
    fadeOutOlderLayers(null, duration);
    return;
  }

  const layer = createLayer('image');
  const el = layer.el;
  el.alt = 'Stage Image';
  const reveal = () => startCrossfade(layer, targetOpacity, duration);
  el.onload = () => {
    if (typeof el.decode === 'function') {
      el.decode().then(reveal).catch(reveal);
    } else {
      reveal();
    }
  };
  el.onerror = () => {
    console.error('[Stage] Image load failed:', src);
    if (!layer.dying) reportMediaError(src, 'load');
  };
  el.src = src;

  setTimeout(() => {
    if (!layer.revealed && mediaLayers.includes(layer)) {
      fadeOutOlderLayers(layer, duration);
    }
  }, NEW_LAYER_FALLBACK_MS);
}

function fadeMedia(targetType, targetOpacity, duration, stopWhenDone) {
  const d = duration > 0 ? duration : 0;
  const targets = mediaLayers.filter(l => !l.dying && (!targetType || l.kind === targetType));
  targets.forEach(layer => {
    if (targetOpacity === 0 && stopWhenDone) {
      fadeOutLayer(layer, d);
      return;
    }
    setLayerOpacity(layer, targetOpacity, d);
    if (layer.kind === 'video' && targetOpacity > 0 && layer.el.paused && layer.el.getAttribute('src')) {
      layer.el.play().catch(e => console.warn('[Stage] Video play during fade-in:', e));
    }
  });
}

function stopAllMedia(fadeDuration = 0) {
  mediaLayers.slice().forEach(l => {
    if (!l.revealed) destroyLayer(l);
    else fadeOutLayer(l, fadeDuration > 0 ? fadeDuration : 0);
  });
}

function panicStop() {
  mediaLayers.slice().forEach(destroyLayer);
  clearSubtitle();
}

// 舞台視窗鍵盤即時直控 (當舞台輸出處於焦點或投影全螢幕時，按 PageDown 亦可直接推進字幕)
window.addEventListener('keydown', (e) => {
  if (!subtitlesEnabled) return; // 字幕關閉時，舞台鍵盤不推字幕
  if (e.code === 'PageDown') {
    e.preventDefault();
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'SUBTITLE_KEY', action: 'next' }));
    }
  } else if (e.code === 'PageUp') {
    e.preventDefault();
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'SUBTITLE_KEY', action: 'prev' }));
    }
  } else if (e.code === 'Backslash' || e.code === 'Backquote') {
    e.preventDefault();
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'SUBTITLE_KEY', action: 'toggleBlank' }));
    }
  }
});

connectWebSocket();
