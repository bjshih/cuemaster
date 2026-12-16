// =============================================================================
// 素材剪輯視窗 (Clip Editor)
// 專案編輯模式：選一個聲音/視訊 cue，按「✂️ 剪輯 / 音量線…」打開。
//   - 波形上畫音量線：點一下新增點、拖曳調整、雙擊刪除 (0–200%)
//   - 拖曳橘色邊線剪掉頭尾 (trimStart / trimEnd)
//   - 聲音淡入 / 淡出秒數、主音量
//   - 播放預覽會照剪輯結果播，調整時立刻聽到
// 設定直接寫進 cue，按 💾 儲存就存進專案檔。
// 需要 app.js (flatCueList、getMediaUrl、getAudioContext…) 與 clip-gain.js。
// =============================================================================
(function () {
  const $ = (id) => document.getElementById(id);
  const modal = $('clip-editor-modal');
  if (!modal) return;

  const canvas = $('clip-editor-canvas');
  const wrap = $('clip-canvas-wrap');
  const note = $('clip-editor-note');
  const titleEl = $('clip-editor-title');
  const fileEl = $('clip-editor-file');
  const timeEl = $('clip-time');
  const lengthEl = $('clip-length');
  const volRange = $('clip-volume');
  const volNum = $('clip-volume-num');
  const volDb = $('clip-volume-db');
  const trimStartIn = $('clip-trim-start');
  const trimEndIn = $('clip-trim-end');
  const fadeInIn = $('clip-fade-in');
  const fadeOutIn = $('clip-fade-out');
  const ptTimeIn = $('clip-point-time');
  const ptLevelIn = $('clip-point-level');
  const ptDeleteBtn = $('clip-point-delete');

  const WAVE_FILE_LIMIT = 300 * 1024 * 1024; // 超過 300MB 的檔案不畫波形 (還是可以剪輯)
  const PEAK_BUCKETS = 2000;
  const CANVAS_H = 220;
  const PAD_X = 12;
  const RULER_H = 22;
  const WAVE_TOP = 10;
  const HIT_POINT = 8;
  const HIT_TRIM = 7;

  let cue = null;          // 正在剪輯的 cue
  let fileDur = NaN;       // 檔案長度 (秒)
  let peaks = null;        // Float32Array [min,max,min,max,...]
  let playhead = 0;        // 播放位置 (秒，檔案時間)
  let selected = null;     // 選取的音量點 (cue.volumeEnvelope 裡的物件)
  let drag = null;         // { kind: 'point' | 'trimStart' | 'trimEnd' | 'seek', p }
  let previewEl = null;
  let previewTimer = null;
  let loadToken = 0;
  const waveCache = new Map(); // url -> { peaks, duration }

  // ---------------------------------------------------------------------------
  // cue 欄位讀寫 (預設值不寫進檔案，保持專案檔乾淨)
  // ---------------------------------------------------------------------------
  const round = (v, d) => Math.round(v * Math.pow(10, d)) / Math.pow(10, d);
  const edit = () => CueClip.getClipEdit(cue);

  function durationKnown() { return Number.isFinite(fileDur) && fileDur > 0; }
  function viewDur() {
    if (durationKnown()) return fileDur;
    const e = edit();
    const maxPt = e.envelope.reduce((m, p) => Math.max(m, p.t), 0);
    return Math.max(10, e.trimEnd, maxPt + 1, playhead + 1);
  }
  function clipEnd() {
    const e = edit();
    return e.trimEnd > 0 ? e.trimEnd : (durationKnown() ? fileDur : NaN);
  }

  function setField(key, value, isDefault) {
    if (!cue) return;
    if (isDefault) delete cue[key];
    else cue[key] = value;
  }

  function setTrimStart(v) {
    let t = Math.max(0, round(v, 2));
    const end = clipEnd();
    if (Number.isFinite(end)) t = Math.min(t, Math.max(0, end - 0.1));
    setField('trimStart', t, t <= 0);
  }
  function setTrimEnd(v) {
    let t = round(v, 2);
    const e = edit();
    if (!(t > 0) || (durationKnown() && t >= fileDur - 0.01)) { setField('trimEnd', 0, true); return; }
    t = Math.max(e.trimStart + 0.1, t);
    if (durationKnown()) t = Math.min(t, fileDur);
    setField('trimEnd', t, false);
  }
  function setVolume(pct) {
    const v = Math.min(100, Math.max(0, Math.round(pct)));
    if (Number.isFinite(v)) cue.volume = v;
  }

  function envelopeList() {
    if (!Array.isArray(cue.volumeEnvelope)) cue.volumeEnvelope = [];
    return cue.volumeEnvelope;
  }
  function tidyEnvelope() {
    if (!cue || !Array.isArray(cue.volumeEnvelope)) return;
    const list = cue.volumeEnvelope;
    list.forEach(p => {
      p.t = Math.max(0, round(+p.t || 0, 2));
      p.v = Math.min(CueClip.ENVELOPE_MAX, Math.max(0, Math.round(+p.v || 0)));
    });
    list.sort((a, b) => a.t - b.t);
    if (!list.length) delete cue.volumeEnvelope;
  }
  function addPoint(t, v) {
    const p = { t: Math.max(0, round(t, 2)), v: Math.min(CueClip.ENVELOPE_MAX, Math.max(0, Math.round(v))) };
    envelopeList().push(p);
    tidyEnvelope();
    return p;
  }
  function deletePoint(p) {
    if (!cue || !Array.isArray(cue.volumeEnvelope)) return;
    const i = cue.volumeEnvelope.indexOf(p);
    if (i >= 0) cue.volumeEnvelope.splice(i, 1);
    if (selected === p) selected = null;
    tidyEnvelope();
  }

  // 改了任何設定：更新畫面、正在播的聲音、Cue 清單與屬性面板
  function changed() {
    if (!cue) return;
    if (typeof applyLiveVolume === 'function') applyLiveVolume(cue);
    if (previewEl && previewEl._clipState && previewEl._clipState.apply) previewEl._clipState.apply();
    if (typeof showVolumeInInspector === 'function') showVolumeInInspector(cue);
    if (typeof updateCueRowUI === 'function') updateCueRowUI(cue);
    refreshFields();
    draw();
  }

  // ---------------------------------------------------------------------------
  // 數字欄位
  // ---------------------------------------------------------------------------
  function setIfIdle(input, value) {
    if (input && document.activeElement !== input) input.value = value;
  }
  function refreshFields() {
    if (!cue) return;
    const e = edit();
    const pct = Math.round(e.volume * 100);
    setIfIdle(volRange, String(pct));
    setIfIdle(volNum, String(pct));
    if (volDb) volDb.textContent = typeof volumeToDbText === 'function' ? volumeToDbText(pct) : '';
    setIfIdle(trimStartIn, String(e.trimStart));
    setIfIdle(trimEndIn, String(e.trimEnd));
    setIfIdle(fadeInIn, String(e.fadeIn));
    setIfIdle(fadeOutIn, String(e.fadeOut));
    const hasSel = !!selected && Array.isArray(cue.volumeEnvelope) && cue.volumeEnvelope.includes(selected);
    if (!hasSel) selected = null;
    [ptTimeIn, ptLevelIn, ptDeleteBtn].forEach(el => { if (el) el.disabled = !hasSel; });
    if (hasSel) {
      setIfIdle(ptTimeIn, String(selected.t));
      setIfIdle(ptLevelIn, String(selected.v));
    }
    const end = clipEnd();
    if (lengthEl) lengthEl.textContent = `剪後長度 ${Number.isFinite(end) ? fmt(end - e.trimStart) : '--'}`;
    updateTimeText();
  }
  function updateTimeText() {
    if (timeEl) timeEl.textContent = `${fmt(playhead)} / ${durationKnown() ? fmt(fileDur) : '--'}`;
  }
  function fmt(sec) {
    if (!Number.isFinite(sec)) return '--';
    sec = Math.max(0, sec);
    const m = Math.floor(sec / 60);
    const s = sec - m * 60;
    return `${m}:${s < 10 ? '0' : ''}${s.toFixed(1)}`;
  }

  function bindNumber(input, onValue) {
    if (!input) return;
    input.addEventListener('input', () => {
      if (!cue || input.value === '') return;
      const v = parseFloat(input.value);
      if (!Number.isFinite(v)) return;
      onValue(v);
      changed();
    });
    input.addEventListener('change', () => { if (cue) { input.blur(); refreshFields(); } });
  }
  bindNumber(volRange, v => { setVolume(v); if (volNum) volNum.value = String(Math.round(v)); });
  bindNumber(volNum, v => { setVolume(v); if (volRange) volRange.value = String(Math.round(v)); });
  bindNumber(trimStartIn, v => setTrimStart(v));
  bindNumber(trimEndIn, v => setTrimEnd(v));
  bindNumber(fadeInIn, v => setField('clipFadeIn', round(Math.max(0, v), 2), !(v > 0)));
  bindNumber(fadeOutIn, v => setField('clipFadeOut', round(Math.max(0, v), 2), !(v > 0)));
  bindNumber(ptTimeIn, v => { if (selected) { selected.t = Math.max(0, v); tidyEnvelope(); } });
  bindNumber(ptLevelIn, v => { if (selected) { selected.v = Math.min(CueClip.ENVELOPE_MAX, Math.max(0, v)); tidyEnvelope(); } });
  if (ptDeleteBtn) ptDeleteBtn.addEventListener('click', () => { if (selected) { deletePoint(selected); changed(); } });

  $('clip-reset-envelope').addEventListener('click', () => {
    if (!cue) return;
    delete cue.volumeEnvelope;
    selected = null;
    changed();
    showToast('已清除音量線');
  });
  $('clip-reset-all').addEventListener('click', () => {
    if (!cue) return;
    ['volumeEnvelope', 'trimStart', 'trimEnd', 'clipFadeIn', 'clipFadeOut'].forEach(k => delete cue[k]);
    cue.volume = 100;
    selected = null;
    changed();
    showToast('已全部重設：音量 100%，不剪輯');
  });
  $('clip-set-duration').addEventListener('click', () => {
    if (!cue) return;
    const end = clipEnd();
    if (!Number.isFinite(end)) { showToast('⚠️ 還不知道檔案長度，請先設定結束時間'); return; }
    cue.duration = round(end - edit().trimStart, 1);
    if (typeof updateInspector === 'function') updateInspector();
    changed();
    showToast(`Duration 已改成 ${cue.duration} 秒`);
  });

  // ---------------------------------------------------------------------------
  // 波形與時間座標
  // ---------------------------------------------------------------------------
  function canvasWidth() {
    return (wrap && wrap.clientWidth) || canvas.clientWidth || 900;
  }
  function waveBottom() { return CANVAS_H - RULER_H - 6; }
  function xOf(t) { return PAD_X + (t / viewDur()) * (canvasWidth() - 2 * PAD_X); }
  function tOf(x) {
    const t = ((x - PAD_X) / (canvasWidth() - 2 * PAD_X)) * viewDur();
    return Math.min(viewDur(), Math.max(0, t));
  }
  function yOfV(v) { return waveBottom() - (v / CueClip.ENVELOPE_MAX) * (waveBottom() - WAVE_TOP); }
  function vOfY(y) {
    const v = ((waveBottom() - y) / (waveBottom() - WAVE_TOP)) * CueClip.ENVELOPE_MAX;
    return Math.min(CueClip.ENVELOPE_MAX, Math.max(0, v));
  }

  function draw() {
    if (!cue || !canvas) return;
    const W = canvasWidth();
    const dpr = window.devicePixelRatio || 1;
    if (canvas.width !== Math.round(W * dpr) || canvas.height !== Math.round(CANVAS_H * dpr)) {
      canvas.width = Math.round(W * dpr);
      canvas.height = Math.round(CANVAS_H * dpr);
      canvas.style.width = W + 'px';
      canvas.style.height = CANVAS_H + 'px';
    }
    let g = null;
    try { g = canvas.getContext('2d'); } catch (e) { g = null; }
    if (!g) return;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    const e = edit();
    const wb = waveBottom();
    const mid = (WAVE_TOP + wb) / 2;
    const halfH = (wb - WAVE_TOP) / 2;
    const xs = xOf(e.trimStart);
    const endT = clipEnd();
    const xe = Number.isFinite(endT) ? xOf(endT) : W - PAD_X;

    g.fillStyle = '#0b1120';
    g.fillRect(0, 0, W, CANVAS_H);

    // 波形
    const isVideo = /\.(mp4|mov|webm)$/i.test(cue.fileTarget || '');
    if (peaks && durationKnown()) {
      const n = peaks.length / 2;
      for (let x = Math.floor(PAD_X); x < W - PAD_X; x++) {
        const t0 = tOf(x);
        const t1 = tOf(x + 1);
        const b0 = Math.floor((t0 / fileDur) * n);
        const b1 = Math.max(b0 + 1, Math.floor((t1 / fileDur) * n));
        let lo = 0, hi = 0;
        for (let b = b0; b < Math.min(n, b1); b++) {
          lo = Math.min(lo, peaks[b * 2]);
          hi = Math.max(hi, peaks[b * 2 + 1]);
        }
        const inClip = x >= xs && x <= xe;
        g.fillStyle = inClip ? (isVideo ? '#a78bfa' : '#60a5fa') : '#334155';
        const y0 = mid - hi * halfH;
        const y1 = mid - lo * halfH;
        g.fillRect(x, y0, 1, Math.max(1, y1 - y0));
      }
    } else {
      g.strokeStyle = '#334155';
      g.beginPath(); g.moveTo(PAD_X, mid); g.lineTo(W - PAD_X, mid); g.stroke();
    }

    // 剪掉的頭尾變暗
    g.fillStyle = 'rgba(0,0,0,0.6)';
    g.fillRect(0, 0, xs, wb + 2);
    g.fillRect(xe, 0, W - xe, wb + 2);

    // 100% 參考線
    g.strokeStyle = 'rgba(148,163,184,0.45)';
    g.setLineDash([4, 4]);
    g.beginPath(); g.moveTo(PAD_X, yOfV(100)); g.lineTo(W - PAD_X, yOfV(100)); g.stroke();
    g.setLineDash([]);
    g.fillStyle = '#94a3b8';
    g.font = '11px sans-serif';
    g.fillText('100%', 2, yOfV(100) - 3);
    g.fillText('200%', 2, WAVE_TOP + 9);
    g.fillText('0%', 2, wb - 2);

    // 實際音量 (主音量 × 音量線 × 淡入淡出)：青色細線
    g.strokeStyle = '#22d3ee';
    g.lineWidth = 1;
    g.beginPath();
    let started = false;
    for (let x = Math.ceil(xs); x <= Math.floor(xe); x += 2) {
      const t = tOf(x);
      const y = yOfV(CueClip.clipGainAt(e, t, fileDur) * 100);
      if (!started) { g.moveTo(x, y); started = true; } else g.lineTo(x, y);
    }
    g.stroke();

    // 音量線：黃色粗線＋點
    g.strokeStyle = '#facc15';
    g.lineWidth = 2;
    g.beginPath();
    const env = e.envelope;
    if (!env.length) {
      g.setLineDash([6, 4]);
      g.moveTo(PAD_X, yOfV(100)); g.lineTo(W - PAD_X, yOfV(100));
    } else {
      g.moveTo(PAD_X, yOfV(env[0].v));
      env.forEach(p => g.lineTo(xOf(p.t), yOfV(p.v)));
      g.lineTo(W - PAD_X, yOfV(env[env.length - 1].v));
    }
    g.stroke();
    g.setLineDash([]);
    g.lineWidth = 1;
    (cue.volumeEnvelope || []).forEach(p => {
      g.beginPath();
      g.arc(xOf(p.t), yOfV(p.v), p === selected ? 6 : 4.5, 0, Math.PI * 2);
      g.fillStyle = p === selected ? '#fff' : '#facc15';
      g.fill();
      g.strokeStyle = '#78350f';
      g.stroke();
    });

    // 剪頭尾的邊線 (橘色)
    [xs, xe].forEach(x => {
      g.fillStyle = '#f97316';
      g.fillRect(x - 1.5, 0, 3, wb + 2);
      g.fillRect(x - 5, 0, 10, 10);
    });

    // 播放位置
    const xp = xOf(playhead);
    g.fillStyle = '#ffffff';
    g.fillRect(xp - 0.5, 0, 1, CANVAS_H - RULER_H);

    // 時間尺
    const rulerY = CANVAS_H - RULER_H;
    g.fillStyle = '#111827';
    g.fillRect(0, rulerY, W, RULER_H);
    const dur = viewDur();
    const pxPerSec = (W - 2 * PAD_X) / dur;
    const step = [0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300].find(s => s * pxPerSec >= 60) || 600;
    g.fillStyle = '#94a3b8';
    g.strokeStyle = '#475569';
    for (let t = 0; t <= dur + 0.001; t += step) {
      const x = xOf(t);
      g.beginPath(); g.moveTo(x, rulerY); g.lineTo(x, rulerY + 5); g.stroke();
      g.fillText(fmtRuler(t, step), x + 2, rulerY + 15);
    }
    g.fillStyle = '#ffffff';
    g.beginPath();
    g.moveTo(xp - 5, rulerY); g.lineTo(xp + 5, rulerY); g.lineTo(xp, rulerY + 7); g.closePath(); g.fill();
  }
  function fmtRuler(t, step) {
    const m = Math.floor(t / 60);
    const s = t - m * 60;
    const sTxt = step < 1 ? s.toFixed(1) : String(Math.round(s));
    return `${m}:${s < 10 ? '0' : ''}${sTxt}`;
  }

  // ---------------------------------------------------------------------------
  // 滑鼠操作
  // ---------------------------------------------------------------------------
  function localXY(ev) {
    const r = canvas.getBoundingClientRect();
    return { x: ev.clientX - r.left, y: ev.clientY - r.top };
  }
  function hitPoint(x, y) {
    const list = (cue && cue.volumeEnvelope) || [];
    let best = null, bestD = HIT_POINT + 1;
    list.forEach(p => {
      const d = Math.hypot(xOf(p.t) - x, yOfV(p.v) - y);
      if (d <= HIT_POINT && d < bestD) { best = p; bestD = d; }
    });
    return best;
  }

  canvas.addEventListener('mousedown', (ev) => {
    if (!cue || ev.button !== 0) return;
    ev.preventDefault();
    canvas.focus();
    const { x, y } = localXY(ev);
    const e = edit();
    if (y >= CANVAS_H - RULER_H) {
      drag = { kind: 'seek' };
      seekTo(tOf(x));
      return;
    }
    const p = hitPoint(x, y);
    if (p) {
      if (ev.detail >= 2) { deletePoint(p); drag = null; changed(); return; } // 雙擊刪除
      selected = p;
      drag = { kind: 'point', p };
      changed();
      return;
    }
    const endT = clipEnd();
    if (Math.abs(x - xOf(e.trimStart)) <= HIT_TRIM) { drag = { kind: 'trimStart' }; return; }
    if (Number.isFinite(endT) && Math.abs(x - xOf(endT)) <= HIT_TRIM) { drag = { kind: 'trimEnd' }; return; }
    // 空白處：新增音量點 (接近 100% 時吸附到 100%)
    let v = vOfY(y);
    if (Math.abs(v - 100) < 4) v = 100;
    selected = addPoint(tOf(x), v);
    drag = { kind: 'point', p: selected };
    changed();
  });

  window.addEventListener('mousemove', (ev) => {
    if (!drag || !cue) return;
    const { x, y } = localXY(ev);
    if (drag.kind === 'seek') { seekTo(tOf(x)); return; }
    if (drag.kind === 'point') {
      drag.p.t = Math.max(0, round(tOf(x), 2));
      let v = vOfY(y);
      if (Math.abs(v - 100) < 3) v = 100;
      drag.p.v = Math.round(v);
      tidyEnvelope();
    } else if (drag.kind === 'trimStart') {
      setTrimStart(tOf(x));
    } else if (drag.kind === 'trimEnd') {
      setTrimEnd(tOf(x));
    }
    changed();
  });
  window.addEventListener('mouseup', () => {
    if (drag) { drag = null; refreshFields(); }
  });

  canvas.addEventListener('keydown', (ev) => {
    if ((ev.code === 'Delete' || ev.code === 'Backspace') && selected) {
      ev.preventDefault();
      deletePoint(selected);
      changed();
    }
  });

  // 剪輯視窗開著時的鍵盤：空白鍵播放/停止、Esc 關閉
  document.addEventListener('keydown', (ev) => {
    if (!isOpen()) return;
    const typing = ['INPUT', 'TEXTAREA', 'SELECT'].includes(ev.target.tagName);
    if (ev.code === 'Escape') { ev.preventDefault(); closeClipEditor(); return; }
    if (typing) return;
    if (ev.code === 'Space') {
      ev.preventDefault();
      if (previewEl) stopPreview(); else startPreview();
    }
  });

  // ---------------------------------------------------------------------------
  // 預覽播放 (照剪輯結果播)
  // ---------------------------------------------------------------------------
  function seekTo(t) {
    playhead = Math.max(0, Math.min(viewDur(), t));
    if (previewEl) {
      try { previewEl.currentTime = playhead; } catch (e) {}
    }
    updateTimeText();
    draw();
  }

  function startPreview() {
    if (!cue) return;
    stopPreview();
    const actx = typeof getAudioContext === 'function' ? getAudioContext() : null;
    const e = edit();
    const end = clipEnd();
    let from = playhead;
    if (from < e.trimStart || (Number.isFinite(end) && from >= end - 0.05)) from = e.trimStart;
    playhead = from;
    const url = getMediaUrl(cue.fileTarget);
    const el = new Audio(from > 0 ? `${url}#t=${from.toFixed(3)}` : url);
    const target = cue;
    CueClip.attachClipEdit(el, () => CueClip.getClipEdit(target), { audioCtx: actx });
    el.volume = 1;
    el.addEventListener('loadedmetadata', () => {
      if (Math.abs((el.currentTime || 0) - from) > 0.1) { try { el.currentTime = from; } catch (err) {} }
    }, { once: true });
    el.onended = () => { if (previewEl === el) stopPreview(); };
    el.onerror = () => { if (previewEl === el) { stopPreview(); showToast(`⚠️ 播不出來（找不到或格式不支援）：${target.fileTarget}`, 6000); } };
    previewEl = el;
    const p = el.play();
    if (p && p.catch) p.catch(err => console.warn('Clip preview play error:', err));
    previewTimer = setInterval(() => {
      if (!previewEl) return;
      playhead = previewEl.currentTime || playhead;
      updateTimeText();
      draw();
    }, 50);
    const btn = $('clip-play');
    if (btn) { btn.textContent = '⏸ 暫停'; btn.classList.add('btn-audition-active'); }
  }

  function stopPreview() {
    clearInterval(previewTimer);
    previewTimer = null;
    if (previewEl) {
      const el = previewEl;
      previewEl = null;
      CueClip.detachClipEdit(el);
      try { el.pause(); el.src = ''; } catch (e) {}
    }
    const btn = $('clip-play');
    if (btn) { btn.textContent = '▶ 播放'; btn.classList.remove('btn-audition-active'); }
  }

  $('clip-play').addEventListener('click', (ev) => {
    ev.currentTarget.blur();
    if (previewEl) stopPreview(); else startPreview();
  });
  $('clip-stop').addEventListener('click', (ev) => {
    ev.currentTarget.blur();
    stopPreview();
    seekTo(edit().trimStart);
  });

  // ---------------------------------------------------------------------------
  // 讀檔案長度與波形
  // ---------------------------------------------------------------------------
  function probeDuration(url, isVideo) {
    return new Promise((resolve) => {
      const el = document.createElement(isVideo ? 'video' : 'audio');
      el.preload = 'metadata';
      let done = false;
      const finish = (v) => {
        if (done) return;
        done = true;
        try { el.removeAttribute('src'); el.load(); } catch (e) {}
        resolve(v);
      };
      el.addEventListener('loadedmetadata', () => finish(el.duration));
      el.addEventListener('error', () => finish(NaN));
      setTimeout(() => finish(NaN), 10000);
      el.src = url;
    });
  }

  async function loadWaveform(url) {
    if (waveCache.has(url)) return waveCache.get(url);
    const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const res = await fetch(url, ctrl ? { signal: ctrl.signal } : undefined);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const len = parseInt(res.headers.get('content-length') || '0', 10);
    if (len > WAVE_FILE_LIMIT) {
      if (ctrl) ctrl.abort();
      return { tooBig: true };
    }
    const buf = await res.arrayBuffer();
    const actx = getAudioContext();
    const audioBuf = await new Promise((resolve, reject) => {
      const p = actx.decodeAudioData(buf, resolve, reject);
      if (p && p.then) p.then(resolve, reject);
    });
    const n = PEAK_BUCKETS;
    const out = new Float32Array(n * 2);
    const chans = [];
    for (let c = 0; c < audioBuf.numberOfChannels; c++) chans.push(audioBuf.getChannelData(c));
    const len2 = audioBuf.length;
    for (let b = 0; b < n; b++) {
      const s0 = Math.floor((b / n) * len2);
      const s1 = Math.max(s0 + 1, Math.floor(((b + 1) / n) * len2));
      let lo = 0, hi = 0;
      for (const ch of chans) {
        for (let i = s0; i < s1; i += 4) {
          const v = ch[i];
          if (v < lo) lo = v;
          if (v > hi) hi = v;
        }
      }
      out[b * 2] = lo;
      out[b * 2 + 1] = hi;
    }
    const result = { peaks: out, duration: audioBuf.duration };
    waveCache.set(url, result);
    return result;
  }

  async function loadMediaInfo(token) {
    const url = getMediaUrl(cue.fileTarget);
    const isVideo = /\.(mp4|mov|webm)$/i.test(cue.fileTarget || '');
    if (note) { note.style.display = ''; note.textContent = '讀取波形中…'; }
    // 長度與波形同時讀，哪個先到就先用
    probeDuration(url, isVideo).then((d) => {
      if (token !== loadToken) return;
      if (Number.isFinite(d) && d > 0 && !durationKnown()) {
        fileDur = d;
        if (note && note.textContent.startsWith('⚠️ 讀不到')) note.textContent = '這個檔案畫不出波形（仍可剪輯與畫音量線）';
        refreshFields();
        draw();
      }
    });
    try {
      const w = await loadWaveform(url);
      if (token !== loadToken) return;
      if (w.tooBig) {
        if (note) note.textContent = '檔案太大，不畫波形（仍可剪輯與畫音量線）';
      } else {
        peaks = w.peaks;
        if (!durationKnown() && w.duration > 0) fileDur = w.duration;
        if (note) note.style.display = 'none';
      }
    } catch (err) {
      if (token !== loadToken) return;
      console.warn('[Clip] 波形讀取失敗:', err);
      if (note) note.textContent = durationKnown()
        ? '這個檔案畫不出波形（仍可剪輯與畫音量線）'
        : '⚠️ 讀不到這個檔案，請確認素材資料夾設定';
    }
    refreshFields();
    draw();
  }

  // ---------------------------------------------------------------------------
  // 開關視窗
  // ---------------------------------------------------------------------------
  function isOpen() { return modal.style.display !== 'none'; }

  function openClipEditor(target) {
    if (!target) { showToast('⚠️ 請先選取一個聲音或視訊 Cue'); return; }
    if (!target.fileTarget || target.fileTarget === '$null') { showToast('⚠️ 這個 Cue 還沒有素材檔案，請先選擇素材'); return; }
    if (typeof cueHasEditableMedia === 'function' && !cueHasEditableMedia(target)) {
      showToast('⚠️ 只有聲音或視訊素材可以剪輯');
      return;
    }
    if (typeof stopAudition === 'function' && typeof isAuditioning !== 'undefined' && isAuditioning) stopAudition();
    cue = target;
    fileDur = NaN;
    peaks = null;
    selected = null;
    drag = null;
    playhead = edit().trimStart;
    loadToken++;
    if (titleEl) titleEl.textContent = `✂️ 素材剪輯：${cue.number ? '#' + cue.number + ' ' : ''}${cue.name || '未命名 Cue'}`;
    if (fileEl) fileEl.textContent = cue.fileTarget;
    modal.style.display = 'flex';
    if (typeof closeAllDropdowns === 'function') closeAllDropdowns();
    refreshFields();
    draw();
    loadMediaInfo(loadToken);
  }

  function closeClipEditor() {
    stopPreview();
    tidyEnvelope();
    modal.style.display = 'none';
    const c = cue;
    cue = null;
    drag = null;
    loadToken++;
    if (c && typeof updateCueRowUI === 'function') updateCueRowUI(c);
    if (typeof updateInspector === 'function') updateInspector();
  }

  $('btn-close-clip-editor').addEventListener('click', closeClipEditor);
  $('clip-done').addEventListener('click', closeClipEditor);
  const openBtn = $('btn-open-clip-editor');
  if (openBtn) openBtn.addEventListener('click', () => {
    openBtn.blur();
    openClipEditor(flatCueList[standbyIndex]);
  });
  window.addEventListener('resize', () => { if (isOpen()) draw(); });

  window.isClipEditorOpen = isOpen;
  window.clipEditorStopPreview = stopPreview;
  window.openClipEditor = openClipEditor;
  window.closeClipEditor = closeClipEditor;
})();
