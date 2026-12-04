/* ---------- إضافة صوتية ---------- */
(function () {
  const LANG = 'ar-LB'; // لو ما تعرف اللهجة، جرّب 'ar-SA' أو 'ar'
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  const TYPE_LABELS = {
    income: 'المدخول', payments: 'المدفوعات', stories: 'القصص والمهام', debts: 'الديون'
  };

  /* ---------- الستايل ---------- */
  const css = `
    .voice-fab {
      position: fixed; left: 20px; bottom: 20px;
      width: 60px; height: 60px; border-radius: 50%;
      border: none; background: #e8743b; color: #fff;
      font-size: 26px; cursor: pointer; z-index: 50;
      box-shadow: 0 6px 18px rgba(0,0,0,0.2);
    }
    .voice-fab:hover { filter: brightness(1.05); }
    .voice-modal {
      position: fixed; inset: 0; z-index: 100;
      background: rgba(15,30,40,0.45);
      display: flex; align-items: center; justify-content: center; padding: 16px;
    }
    .voice-modal[hidden] { display: none; }
    .voice-card {
      background: #fff; border-radius: 18px; padding: 20px;
      width: 100%; max-width: 460px;
      box-shadow: 0 12px 40px rgba(0,0,0,0.25);
    }
    .voice-head {
      display: flex; justify-content: space-between; align-items: center;
      margin-bottom: 12px; color: #1b5e7e; font-size: 18px;
    }
    .voice-head span { font-size: 13px; color: #7a8794; }
    #voiceText {
      width: 100%; min-height: 110px; resize: vertical;
      font: inherit; font-size: 16px; padding: 12px;
      border: 1px solid #e3e7ea; border-radius: 12px;
      background: #fafbfc; color: #1f2d3a;
    }
    #voiceText:focus { outline: none; border-color: #1b5e7e; background: #fff; }
    .voice-hint { font-size: 13px; color: #7a8794; min-height: 20px; margin: 8px 0 12px; }
    .voice-actions { display: flex; gap: 8px; flex-wrap: wrap; justify-content: flex-end; }
    .voice-actions button {
      font: inherit; padding: 10px 16px; border-radius: 999px;
      border: 1px solid #e3e7ea; background: #fff; color: #1b5e7e; cursor: pointer;
    }
    .voice-actions .rec.on { background: #d64545; border-color: #d64545; color: #fff; }
    .voice-actions .save { background: #e8743b; border: none; color: #fff; font-weight: 700; }
  `;
  const style = document.createElement('style');
  style.textContent = css;
  document.head.appendChild(style);

  /* ---------- الواجهة ---------- */
  document.body.insertAdjacentHTML('beforeend', `
    <button class="voice-fab" id="voiceFab" aria-label="إضافة صوتية" title="إضافة صوتية">🎙️</button>
    <div class="voice-modal" id="voiceModal" hidden>
      <div class="voice-card" role="dialog" aria-modal="true">
        <div class="voice-head"><strong>إضافة صوتية</strong><span id="voiceTab"></span></div>
        <textarea id="voiceText" placeholder="مثال: أجار 800 دولار"></textarea>
        <p class="voice-hint" id="voiceHint"></p>
        <div class="voice-actions">
          <button class="rec" id="voiceRec">🎙️ ابدأ الكلام</button>
          <button id="voiceCancel">إلغاء</button>
          <button class="save" id="voiceSave">أضف</button>
        </div>
      </div>
    </div>
  `);

  const $ = id => document.getElementById(id);
  const fab = $('voiceFab');
  const modal = $('voiceModal');
  const ta = $('voiceText');
  const hint = $('voiceHint');
  const tabLabel = $('voiceTab');
  const recBtn = $('voiceRec');
  const cancelBtn = $('voiceCancel');
  const saveBtn = $('voiceSave');

  const activeType = () => document.querySelector('.tab.active').dataset.tab;
  const setHint = msg => { hint.textContent = msg; };

  /* ---------- تحليل النص ---------- */
  const AR_DIGITS = { '٠':'0','١':'1','٢':'2','٣':'3','٤':'4','٥':'5','٦':'6','٧':'7','٨':'8','٩':'9' };

  function parseVoice(raw) {
    const t = raw.replace(/[٠-٩]/g, d => AR_DIGITS[d]).replace(/[،,]/g, ' ').trim();

    const numMatch = t.match(/\d+(?:\.\d+)?/);
    const amount = numMatch ? parseFloat(numMatch[0]) : null;

    const sign = /خصم|ناقص|سدد|رجع|رجّع/.test(t) ? -1 : 1;

    let priority = null;
    if (/عالي/.test(t)) priority = 'عالية';
    else if (/متوسط/.test(t)) priority = 'متوسطة';
    else if (/منخفض/.test(t)) priority = 'منخفضة';

    const noise = /خصم|ناقص|سدد|رجع|رجّع|دفعت|دفعنا|أولوية|اولوية|عالي[ةه]?|متوسط[ةه]?|منخفض[ةه]?|دولار|دولارات|\$|ليرة|ليرات|دينار/g;
    let label = t.replace(numMatch ? numMatch[0] : '', ' ').replace(noise, ' ');
    label = label.replace(/\s+/g, ' ').trim();

    return { label, amount, sign, priority };
  }

  /* ---------- التعرف على الصوت ---------- */
  let rec = null;
  let listening = false;
  let base = '';
  let chunk = '';

  function startListening() {
    if (!SR) {
      setHint('المتصفح ما بيدعم الصوت. اكتب بدلها، أو جرّب Chrome.');
      return;
    }
    if (!rec) {
      rec = new SR();
      rec.lang = LANG;
      rec.continuous = true;
      rec.interimResults = true;

      rec.onresult = e => {
        let interim = '';
        for (let i = e.resultIndex; i < e.results.length; i++) {
          const r = e.results[i];
          if (r.isFinal) chunk += r[0].transcript + ' ';
          else interim += r[0].transcript;
        }
        ta.value = (base + chunk + interim).trim();
      };

      rec.onerror = e => {
        const msgs = {
          'not-allowed': 'اسمح للمتصفح باستخدام الميكروفون.',
          'no-speech': 'ما سمعت شي، جرّب مرة ثانية.',
          'network': 'في مشكلة بالاتصال.'
        };
        setHint(msgs[e.error] || 'صار خطأ بالتعرف على الصوت.');
      };

      rec.onend = () => {
        listening = false;
        recBtn.classList.remove('on');
        recBtn.textContent = '🎙️ ابدأ الكلام';
      };
    }

    base = ta.value.trim() ? ta.value.trim() + ' ' : '';
    chunk = '';
    try {
      rec.start();
      listening = true;
      recBtn.classList.add('on');
      recBtn.textContent = '⏹ وقّف';
      setHint('احكي الحين...');
    } catch (err) {
      setHint('ما قدرت أبدأ، جرّب مرة ثانية.');
    }
  }

  function stopListening() {
    if (rec && listening) rec.stop();
  }

  /* ---------- فتح / إغلاق ---------- */
  function open() {
    tabLabel.textContent = TYPE_LABELS[activeType()] || '';
    ta.value = '';
    recBtn.style.display = SR ? '' : 'none';
    setHint(SR
      ? 'اضغط ابدأ واحكي، أو اكتب مباشرة. بعدين اضغط أضف.'
      : 'المتصفح ما بيدعم الصوت، اكتب مباشرة.');
    modal.hidden = false;
    setTimeout(() => ta.focus(), 50);
  }

  function close() {
    stopListening();
    modal.hidden = true;
  }

  /* ---------- تعبئة الفورم وإرساله ---------- */
  function fillAndSubmit(type, p) {
    const form = document.querySelector(`.add-form[data-type="${type}"]`);
    form.querySelector('[name="label"]').value = p.label || 'بدون عنوان';

    if (type === 'stories') {
      form.querySelector('[name="cost"]').value = p.amount ?? '';
      form.querySelector('[name="priority"]').value = p.priority || 'متوسطة';
    } else {
      form.querySelector('[name="amount"]').value = p.amount;
      const signBtn = form.querySelector(`.sign[data-sign="${p.sign}"]`);
      if (signBtn) signBtn.click();
    }

    if (form.requestSubmit) form.requestSubmit();
    else form.dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
  }

  function save() {
    const text = ta.value.trim();
    if (!text) {
      setHint('اكتب أو احكي شي أول.');
      return;
    }
    const type = activeType();
    const p = parseVoice(text);

    if (type !== 'stories' && p.amount === null) {
      setHint('ما لقيت مبلغ. اكتب الرقم بالنص، مثلاً 500.');
      return;
    }

    stopListening();
    fillAndSubmit(type, p);
    close();
  }

  /* ---------- الأحداث ---------- */
  fab.addEventListener('click', open);
  cancelBtn.addEventListener('click', close);
  saveBtn.addEventListener('click', save);
  recBtn.addEventListener('click', () => (listening ? stopListening() : startListening()));
  modal.addEventListener('click', e => { if (e.target === modal) close(); });
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && !modal.hidden) close();
  });
})();
