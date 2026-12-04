/* ---------- أصوات خفيفة للواجهة (بدون ملفات خارجية) ---------- */
(function () {
  const KEY = 'mezan-sound';
  let enabled = localStorage.getItem(KEY) !== 'off';
  let ctx = null;

  function audio() {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
    }
    if (ctx.state === 'suspended') ctx.resume();
    return ctx;
  }

  // نغمة قصيرة بغلاف صوتي ناعم
  function tone(freq, delay, dur, vol, type, slideTo) {
    const a = audio();
    if (!a) return;
    const t = a.currentTime + delay;
    const osc = a.createOscillator();
    const gain = a.createGain();
    osc.type = type || 'sine';
    osc.frequency.setValueAtTime(freq, t);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(freq * slideTo, t + dur);
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(vol, t + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(gain).connect(a.destination);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  const api = {
    tick() {
      if (!enabled) return;
      tone(880, 0, 0.08, 0.04, 'sine', 0.85);
    },
    success() {
      if (!enabled) return;
      [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => tone(f, i * 0.09, 0.4, 0.05, 'sine'));
    },
    toggle() {
      enabled = !enabled;
      localStorage.setItem(KEY, enabled ? 'on' : 'off');
      renderBtn();
      if (enabled) api.tick();
    },
    isOn() { return enabled; }
  };
  window.mezanSound = api;

  // زر تشغيل/كتم الصوت أسفل القائمة
  let btn = null;
  function renderBtn() {
    if (btn) btn.textContent = enabled ? '🔊 الصوت: شغّال' : '🔇 الصوت: مكتوم';
  }
  function mountBtn() {
    const foot = document.querySelector('.sidebar-foot');
    if (!foot || btn) return;
    btn = document.createElement('button');
    btn.className = 'btn-ghost';
    btn.addEventListener('click', api.toggle);
    foot.prepend(btn);
    renderBtn();
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', mountBtn);
  } else {
    mountBtn();
  }
})();
