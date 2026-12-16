// =============================================================================
// 素材剪輯共用模組 (控制台 app.js、剪輯視窗 clip-editor.js、舞台 stage.js 共用)
//
// 每個聲音/視訊 cue 可以有這些選填欄位 (沒寫就是不剪、不調)：
//   volume         整段主音量 0–100 (%)，預設 100
//   trimStart      從檔案第幾秒開始播 (剪掉開頭)，預設 0
//   trimEnd        播到檔案第幾秒停 (剪掉結尾)，0 或沒寫 = 播到檔案結束
//   clipFadeIn     開始時聲音淡入秒數
//   clipFadeOut    結束時聲音淡出秒數
//   volumeEnvelope 音量線：[{ t: 檔案時間(秒), v: 0–200 (%) }, ...]
//                  點跟點之間直線變化；第一點之前、最後一點之後維持該點音量
//
// 實際音量 = 主音量 × 音量線 × 頭尾淡入淡出 × 淡化 cue 的音量
// 淡化 cue 仍然照舊改 element.volume，這裡把 element.volume 接管成
// 「淡化音量」，所以原本的淡化程式碼不用改。
// =============================================================================
(function (global) {
  const ENVELOPE_MAX = 200; // 音量線最高 200% (約 +6 dB)
  const TICK_MS = 40;

  function num(v, d) {
    const n = parseFloat(v);
    return Number.isFinite(n) ? n : d;
  }
  function clamp(v, lo, hi) {
    return Math.min(hi, Math.max(lo, v));
  }

  function normalizeEnvelope(list) {
    if (!Array.isArray(list)) return [];
    return list
      .map(p => ({ t: Math.max(0, num(p && p.t, NaN)), v: clamp(num(p && p.v, NaN), 0, ENVELOPE_MAX) }))
      .filter(p => Number.isFinite(p.t) && Number.isFinite(p.v))
      .sort((a, b) => a.t - b.t);
  }

  // 從 cue 讀出剪輯設定 (數字都整理好)
  function getClipEdit(cue) {
    const c = cue || {};
    const trimStart = Math.max(0, num(c.trimStart, 0));
    let trimEnd = num(c.trimEnd, 0);
    trimEnd = trimEnd > trimStart ? trimEnd : 0;
    return {
      volume: clamp(num(c.volume, 100), 0, 100) / 100,
      trimStart,
      trimEnd, // 0 = 到檔案結束
      fadeIn: Math.max(0, num(c.clipFadeIn, 0)),
      fadeOut: Math.max(0, num(c.clipFadeOut, 0)),
      envelope: normalizeEnvelope(c.volumeEnvelope)
    };
  }

  function hasClipEdit(edit) {
    return !!edit && (edit.volume !== 1 || edit.trimStart > 0 || edit.trimEnd > 0 ||
      edit.fadeIn > 0 || edit.fadeOut > 0 || edit.envelope.length > 0);
  }

  function hasTrimOrShape(edit) {
    return !!edit && (edit.trimStart > 0 || edit.trimEnd > 0 || edit.fadeIn > 0 || edit.fadeOut > 0 || edit.envelope.length > 0);
  }

  // 音量線在 t 秒的倍數 (1 = 100%)
  function envelopeAt(envelope, t) {
    const env = envelope || [];
    if (!env.length) return 1;
    if (t <= env[0].t) return env[0].v / 100;
    const last = env[env.length - 1];
    if (t >= last.t) return last.v / 100;
    for (let i = 1; i < env.length; i++) {
      const a = env[i - 1];
      const b = env[i];
      if (t <= b.t) {
        const span = b.t - a.t;
        const p = span > 0 ? (t - a.t) / span : 1;
        return (a.v + (b.v - a.v) * p) / 100;
      }
    }
    return last.v / 100;
  }

  // 剪輯後的結束時間 (秒)。不知道檔案長度又沒剪尾時回傳 NaN
  function clipEndTime(edit, fileDuration) {
    if (edit.trimEnd > 0) return edit.trimEnd;
    return Number.isFinite(fileDuration) && fileDuration > 0 ? fileDuration : NaN;
  }

  // 頭尾淡入淡出的倍數
  function fadeFactorAt(edit, t, fileDuration) {
    let f = 1;
    if (edit.fadeIn > 0) f *= clamp((t - edit.trimStart) / edit.fadeIn, 0, 1);
    const end = clipEndTime(edit, fileDuration);
    if (edit.fadeOut > 0 && Number.isFinite(end)) f *= clamp((end - t) / edit.fadeOut, 0, 1);
    return f;
  }

  // 剪輯設定在 t 秒的音量 (不含淡化 cue)
  function clipGainAt(edit, t, fileDuration) {
    return edit.volume * envelopeAt(edit.envelope, t) * fadeFactorAt(edit, t, fileDuration);
  }

  // 有沒有超過 100% 的地方 (要用電腦的音效引擎才放得大)
  function needsBoost(edit) {
    return edit.volume * edit.envelope.reduce((m, p) => Math.max(m, p.v / 100), 1) > 1.0001;
  }

  // 給 <audio>/<video> 的網址加上起始時間 (#t=)，讓剪掉的開頭不會先響一下
  function withStartFragment(url, edit) {
    if (!url || !edit || !(edit.trimStart > 0)) return url;
    return `${url.split('#')[0]}#t=${edit.trimStart.toFixed(3)}`;
  }

  const nativeVolume = (typeof HTMLMediaElement !== 'undefined')
    ? Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'volume')
    : null;

  function setNativeVolume(el, v) {
    try {
      if (nativeVolume && nativeVolume.set) nativeVolume.set.call(el, clamp(v, 0, 1));
    } catch (e) {}
  }

  function detachClipEdit(el) {
    const st = el && el._clipState;
    if (!st) return;
    clearInterval(st.timer);
    st.stopped = true;
  }

  // 把剪輯設定套到一個 <audio>/<video> 上。
  // editSource：剪輯設定物件，或每次呼叫都回傳最新設定的函式 (調整時正在播的聲音立刻跟著變)
  // opts.audioCtx：需要放大超過 100% 時用的 AudioContext (沒有或還沒啟動就最多 100%)
  // opts.onTrimEnd：播到剪輯結尾時呼叫 (元素也會收到 ended 事件)
  function attachClipEdit(el, editSource, opts = {}) {
    if (!el) return null;
    detachClipEdit(el);
    const getEdit = typeof editSource === 'function' ? editSource : () => editSource;

    const prev = el._clipState;
    const st = {
      fadeVol: prev ? prev.fadeVol : 1,
      gain: prev ? prev.gain : null, // 一個元素只能接一次音效引擎，重用時沿用
      ctx: prev ? prev.ctx : null,
      timer: null,
      stopped: false,
      ended: false
    };
    el._clipState = st;

    const apply = () => {
      if (st.stopped) return;
      const edit = getEdit() || getClipEdit(null);
      const t = num(el.currentTime, 0);
      const g = st.fadeVol * clipGainAt(edit, t, num(el.duration, NaN));
      if (st.gain && st.ctx) {
        setNativeVolume(el, 1);
        try {
          st.gain.gain.setTargetAtTime(Math.max(0, g), st.ctx.currentTime, 0.015);
        } catch (e) {
          st.gain.gain.value = Math.max(0, g);
        }
      } else {
        setNativeVolume(el, g);
      }
    };
    st.apply = apply;

    // 接管 element.volume：淡化 cue 讀寫的是「淡化音量」
    if (!el._clipVolumeHooked) {
      Object.defineProperty(el, 'volume', {
        configurable: true,
        get() { return el._clipState ? el._clipState.fadeVol : 1; },
        set(v) {
          const s = el._clipState;
          const n = clamp(num(v, 1), 0, 1);
          if (s) { s.fadeVol = n; if (s.apply) s.apply(); }
          else setNativeVolume(el, n);
        }
      });
      el._clipVolumeHooked = true;
    }

    // 超過 100% 才接上音效引擎 (只在已經啟動的情況下，避免沒聲音)
    const edit0 = getEdit() || getClipEdit(null);
    const ctx = opts.audioCtx;
    if (!st.gain && needsBoost(edit0) && ctx && ctx.state === 'running' && typeof ctx.createMediaElementSource === 'function') {
      try {
        const srcNode = ctx.createMediaElementSource(el);
        const gainNode = ctx.createGain();
        srcNode.connect(gainNode);
        gainNode.connect(ctx.destination);
        st.gain = gainNode;
        st.ctx = ctx;
      } catch (e) {
        console.warn('[Clip] 無法接上音效引擎，音量最多 100%：', e);
      }
    }

    // 剪掉開頭：跳到 trimStart
    const seekToStart = () => {
      const e = getEdit();
      if (e && e.trimStart > 0 && num(el.currentTime, 0) < e.trimStart - 0.05) {
        try { el.currentTime = e.trimStart; } catch (err) {}
      }
    };
    if (edit0.trimStart > 0) {
      if (el.readyState >= 1) seekToStart();
      el.addEventListener('loadedmetadata', seekToStart, { once: true });
    }

    apply();
    st.timer = setInterval(() => {
      if (st.stopped) { clearInterval(st.timer); return; }
      // 元素已被停止 / 清掉來源 → 結束監看
      if (!el.getAttribute('src') || el.ended) { detachClipEdit(el); return; }
      apply();
      const e = getEdit();
      if (e && e.trimEnd > 0 && !el.paused && !st.ended && num(el.currentTime, 0) >= e.trimEnd - 0.02) {
        st.ended = true;
        try { el.pause(); } catch (err) {}
        detachClipEdit(el);
        if (typeof opts.onTrimEnd === 'function') opts.onTrimEnd();
        try { el.dispatchEvent(new Event('ended')); } catch (err) {}
      }
    }, TICK_MS);
    return st;
  }

  global.CueClip = {
    ENVELOPE_MAX,
    getClipEdit,
    hasClipEdit,
    hasTrimOrShape,
    envelopeAt,
    fadeFactorAt,
    clipGainAt,
    clipEndTime,
    needsBoost,
    withStartFragment,
    attachClipEdit,
    detachClipEdit,
    normalizeEnvelope
  };
})(typeof window !== 'undefined' ? window : globalThis);
