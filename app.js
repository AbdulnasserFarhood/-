/* ---------- الاتصال بجدول Google Sheets ---------- */
const SHEET_URL = 'https://script.google.com/macros/s/AKfycbyaqsW3avi6anJ1aTXC0C0vEpWDkg8L-1emej9Tgu9l3ORVdFTVLLm3LFj1Kgg_0Zbc/exec';
// التوكن من تسجيل دخول Google (ما في سر مكشوف بالكود). بيتعبى من index.html
let idToken = null;
window.mezanOnCredential = token => {
  idToken = token;
  setStatus('✓ مسجّل دخول');
  flushOutbox();
  pullFromSheet(true);
};
function setLocked(on) {
  document.body.classList.toggle('locked', on);
}
function requireSignIn() {
  idToken = null;
  setLocked(true);
  setStatus('🔒 سجّل دخول عشان تتزامن مع الجدول');
}

const SHEET_ENABLED = () => !!SHEET_URL && !SHEET_URL.startsWith('ضع');

/* ---------- طابور الإرسال (outbox) ----------
   كل كتابة للجدول بتنحفظ محلياً أول، وبتنمسح بس لما الجدول يرد.
   إذا ما في نت، بتضل بالطابور وبتنعاد لما يرجع الاتصال. */
const OUTBOX_KEY = 'mezan-outbox';
let outbox = loadOutbox();
let flushing = false;

function loadOutbox() {
  try { return JSON.parse(localStorage.getItem(OUTBOX_KEY)) || []; }
  catch (e) { return []; }
}
function saveOutbox() {
  localStorage.setItem(OUTBOX_KEY, JSON.stringify(outbox));
}

// true = الجدول رد (حتى لو برفض العملية منطقياً، زي "غير موجود")
// false = الطلب ما وصل، فنعيد المحاولة لاحقاً
async function sendJob(payload) {
  if (!idToken) return false;   // ما في تسجيل دخول: نبقي العملية بالطابور
  try {
    const res = await fetch(SHEET_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ token: idToken, ...payload })
    });
    const j = JSON.parse(await res.text());
    if (j.error === 'unauthorized') {
      // التوكن منتهي أو غلط: ما نحذف العملية، نطلب تسجيل دخول مرة ثانية
      requireSignIn();
      return false;
    }
    if (!j.ok) console.warn('الجدول رفض العملية:', j.error, payload);
    return true;
  } catch (err) {
    return false;
  }
}

async function flushOutbox() {
  if (flushing || !outbox.length || !SHEET_ENABLED()) return;
  flushing = true;
  let sent = 0;
  try {
    while (outbox.length) {
      if (!(await sendJob(outbox[0]))) break;
      outbox.shift();
      saveOutbox();
      sent++;
    }
  } finally {
    flushing = false;
  }
  if (outbox.length) setStatus(`⏳ ${outbox.length} عنصر بانتظار الإرسال`);
  else if (sent) setTimeout(() => pullFromSheet(false), 1500);
}

function postToSheet(payload) {
  if (!SHEET_ENABLED()) return;
  outbox.push(payload);
  saveOutbox();
  flushOutbox();
}

const slim = x => ({
  label: x.label,
  amount: x.amount,
  done: !!x.done,
  priority: x.priority || '',
  date: x.date || '',
  ...(x.onBalance !== undefined ? { onBalance: !!x.onBalance } : {}),
  ...(x.group !== undefined ? { group: String(x.group || '').trim() } : {})
});

function sendToSheet(type, item) {
  postToSheet({ type, ...slim(item) });
}

function sendEdit(type, oldItem, next) {
  postToSheet({ action: 'edit', type, old: slim(oldItem), next: slim(next) });
}

function sendDelete(type, item) {
  postToSheet({ action: 'delete', type, item: slim(item) });
}

async function sendReplaceAll() {
  if (!idToken) { requireSignIn(); return { ok: false, error: 'سجّل دخول أول' }; }
  const payload = {
    token: idToken,
    action: 'replaceAll',
    data: {
      income: data.income.map(slim),
      payments: data.payments.map(slim),
      stories: data.stories.map(slim),
      debts: data.debts.map(slim)
    }
  };
  try {
    const res = await fetch(SHEET_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(payload)
    });
    const text = await res.text();
    try {
      return JSON.parse(text);
    } catch (e) {
      return { ok: false, error: 'رد غير متوقع: ' + text.slice(0, 120) };
    }
  } catch (err) {
    return { ok: false, error: 'ما قدرت أوصل للجدول (' + err.message + ')' };
  }
}

/* ---------- التخزين المحلي ---------- */
const STORAGE_KEY = 'mosahati-v1';
const FINANCE = ['income', 'payments', 'debts', 'savings'];

const emptyData = () => ({ income: [], payments: [], debts: [], stories: [], savings: [] });
let data = loadData();
let editing = null;

function loadData() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? { ...emptyData(), ...JSON.parse(raw) } : emptyData();
  } catch (e) {
    console.error('تعذّر قراءة البيانات', e);
    return emptyData();
  }
}

function saveData() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
}

/* ---------- أدوات ---------- */
const round2 = n => Math.round(n * 100) / 100;
const fmt = n => Math.abs(Number(n || 0)).toLocaleString('en-US', {
  minimumFractionDigits: 2, maximumFractionDigits: 2
});
const signed = n => (n < 0 ? '−' : '+') + fmt(n);
const net = arr => round2(arr.reduce((s, x) => s + Number(x.amount || 0), 0));
const newId = () => (crypto.randomUUID
  ? crypto.randomUUID()
  : Date.now().toString(36) + Math.random().toString(36).slice(2));
const isEditing = (type, id) => !!editing && editing.type === type && editing.id === id;

const pad = n => String(n).padStart(2, '0');
const todayISO = () => {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
const fmtDate = iso => {
  if (!iso) return '';
  const [y, m, d] = iso.split('-');
  return `${d}/${m}/${y}`;
};
function fillDates() {
  document.querySelectorAll('input[name="date"]').forEach(i => {
    if (!i.value) i.value = todayISO();
  });
}

/* ---------- الحساب ----------
   - المدخول والمدفوعات: بينخصموا فوراً.
   - الدين (+): متبقي علينا، ما بينخصم من الرصيد.
     السداد (−): بينخصم من الرصيد وبيقلّل المتبقي.
   - المدخرات: بتنخصم من الرصيد المتاح، وما بتتأثر بأي شي تاني.
*/
function calc() {
  const rd = resetDate();
  const inRange = arr => arr.filter(x => !rd || !x.date || x.date >= rd);
  const income = net(inRange(data.income));
  const payments = net(inRange(data.payments));
  const owed = net(inRange(data.debts));
  const repaid = round2(inRange(data.debts)
    .filter(x => Number(x.amount) < 0)
    .reduce((s, x) => s + Math.abs(Number(x.amount)), 0));
  const savings = net(inRange(data.savings));   // للعرض بس
  // المدخرات ما تدخل بالناتج أبداً
  const storiesOnBal = round2(inRange(data.stories.filter(x => x.onBalance))
    .reduce((s, x) => s + Number(x.amount || 0), 0));
  const spendable = round2(income - payments - repaid - storiesOnBal);
  const stories = round2(data.stories
    .filter(x => !x.done)
    .reduce((s, x) => s + Number(x.amount || 0), 0));

  return {
    income, payments, owed, repaid, savings, spendable, stories,
    storiesDone: data.stories.filter(x => x.done).length,
    storiesTotal: data.stories.length,
    lists: {
      income: data.income,
      payments: data.payments,
      debts: data.debts,
      savings: data.savings
    }
  };
}

/* ---------- التابات ---------- */
const tabs = document.querySelectorAll('.tab');
const panels = document.querySelectorAll('.panel');
tabs.forEach(tab => tab.addEventListener('click', () => {
  editing = null;
  tabs.forEach(t => t.classList.remove('active'));
  panels.forEach(p => p.classList.remove('active'));
  tab.classList.add('active');
  document.getElementById(tab.dataset.tab).classList.add('active');
}));

/* ---------- تبديل + / − ---------- */
function resetSign(form) {
  const signInput = form.querySelector('[name="sign"]');
  if (!signInput) return;
  form.querySelectorAll('.sign').forEach((b, i) => b.classList.toggle('active', i === 0));
  signInput.value = '1';
}

document.querySelectorAll('.sign-toggle').forEach(group => {
  group.querySelectorAll('.sign').forEach(btn => btn.addEventListener('click', () => {
    group.querySelectorAll('.sign').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    group.closest('form').querySelector('[name="sign"]').value = btn.dataset.sign;
  }));
});

/* ---------- الإضافة ---------- */
document.querySelectorAll('.add-form').forEach(form => {
  form.addEventListener('submit', e => {
    e.preventDefault();
    const type = form.dataset.type;
    const label = form.querySelector('[name="label"]').value.trim();
    if (!label) return;

    const dateEl = form.querySelector('[name="date"]');
    const date = (dateEl && dateEl.value) || todayISO();

    let item;
    if (type === 'stories') {
      const cost = parseFloat(form.querySelector('[name="cost"]').value) || 0;
      const priority = form.querySelector('[name="priority"]').value;
      const balEl = form.querySelector('[name="onBalance"]');
      item = { id: newId(), label, amount: round2(Math.abs(cost)), done: false, priority, date,
               onBalance: !!balEl && balEl.value === 'yes' };
      data.stories.push(item);
    } else {
      const raw = parseFloat(form.querySelector('[name="amount"]').value);
      if (isNaN(raw)) return;
      const signEl = form.querySelector('[name="sign"]');
      const sign = signEl ? (Number(signEl.value) || 1) : 1;
      item = { id: newId(), label, amount: round2(Math.abs(raw) * sign), done: false, date };
      data[type].push(item);
    }

    if (type === 'payments' || type === 'stories') {
      const gEl = form.querySelector('[name="group"]');
      item.group = gEl ? gEl.value.trim() : '';
    }
    saveData();
    sendToSheet(type, item);

    form.reset();
    resetSign(form);
    form.querySelector('[name="label"]').focus();
    render();
  });
});

/* ---------- أزرار العنصر ---------- */
function actionBtn(text, cls, title, onClick) {
  const b = document.createElement('button');
  b.className = 'icon-btn ' + cls;
  b.textContent = text;
  b.title = title;
  b.addEventListener('click', onClick);
  return b;
}

function itemActions(type, item) {
  const wrap = document.createElement('div');
  wrap.className = 'item-actions';
  wrap.appendChild(actionBtn('✎', 'edit', 'تعديل', () => {
    editing = { type, id: item.id };
    render();
  }));
  wrap.appendChild(actionBtn('✕', 'del', 'حذف', () => {
    if (!confirm('حذف هالعنصر؟ (بينحذف من الجدول كمان)')) return;
    sendDelete(type, item);
    data[type] = data[type].filter(x => x.id !== item.id);
    if (isEditing(type, item.id)) editing = null;
    saveData();
    render();
  }));
  return wrap;
}

function bindEditKeys(el, onSave, onCancel) {
  el.addEventListener('keydown', e => {
    if (e.key === 'Enter') { e.preventDefault(); onSave(); }
    if (e.key === 'Escape') { e.preventDefault(); onCancel(); }
  });
}

function commitEdit(type, oldItem, next) {
  const list = data[type];
  const idx = list.findIndex(x => x.id === oldItem.id);
  if (idx >= 0) list[idx] = next;
  editing = null;
  saveData();
  sendEdit(type, oldItem, next);
  render();
}

function cancelEdit() {
  editing = null;
  render();
}

function editActions(onSave) {
  const wrap = document.createElement('div');
  wrap.className = 'item-actions';
  wrap.appendChild(actionBtn('✓', 'save', 'حفظ', onSave));
  wrap.appendChild(actionBtn('✕', '', 'إلغاء', cancelEdit));
  return wrap;
}

/* ---------- عرض المالية ---------- */
function renderFinance(type) {
  const ul = document.querySelector(`[data-list="${type}"]`);
  const empty = document.querySelector(`[data-empty="${type}"]`);
  if (!ul) return;
  ul.innerHTML = '';

  if (type === 'payments') {
    ensureFilterBar('payments');
    fillFilter('payments', data.payments);
    const shown = data.payments.filter(x => matchesFilter('payments', x));
    renderPaymentGroups(ul, shown);
    const tot = document.getElementById('paymentsTotal');
    if (tot) tot.textContent = `المجموع: ${signed(net(shown))} · ${shown.length} بند`;
    if (empty) empty.classList.toggle('hidden', data.payments.length > 0);
    return;
  }

  data[type].forEach(item => {
    if (isEditing(type, item.id)) {
      ul.appendChild(financeEditRow(type, item));
      return;
    }

    const li = document.createElement('li');
    li.className = 'item';

    const main = document.createElement('div');
    main.className = 'item-main';
    const name = document.createElement('span');
    name.className = 'item-name';
    name.textContent = item.label;
    main.appendChild(name);
    if (item.date) {
      const d = document.createElement('span');
      d.className = 'item-date';
      d.textContent = fmtDate(item.date);
      main.appendChild(d);
    }

    const amt = document.createElement('span');
    amt.className = 'item-amount ' + (item.amount < 0 ? 'neg' : 'pos');
    amt.textContent = signed(item.amount);

    if (type === 'payments') {
      li.classList.toggle('is-done', !!item.done);
      li.append(paidCheck(type, item), main, amt, itemActions(type, item));
    } else {
      li.append(main, amt, itemActions(type, item));
    }
    ul.appendChild(li);
  });

  if (empty) empty.classList.toggle('hidden', data[type].length > 0);
}

function financeEditRow(type, item) {
  const li = document.createElement('li');
  li.className = 'item editing';

  const label = document.createElement('input');
  label.type = 'text';
  label.value = item.label;
  label.maxLength = 80;
  label.className = 'edit-input';

  const amount = document.createElement('input');
  amount.type = 'number';
  amount.step = '0.01';
  amount.value = item.amount;
  amount.className = 'edit-input edit-amount';
  amount.title = 'اكتب رقم سالب للخصم';

  const date = document.createElement('input');
  date.type = 'date';
  date.value = item.date || todayISO();
  date.className = 'edit-input';

  const save = () => {
    const newLabel = label.value.trim();
    const newAmount = parseFloat(amount.value);
    if (!newLabel || isNaN(newAmount)) return;
    commitEdit(type, item, { ...item, label: newLabel, amount: round2(newAmount), date: date.value || item.date });
  };

  bindEditKeys(label, save, cancelEdit);
  bindEditKeys(amount, save, cancelEdit);
  bindEditKeys(date, save, cancelEdit);

  li.append(label, amount, date, editActions(save));
  setTimeout(() => label.focus(), 0);
  return li;
}

/* ---------- تجميع المدفوعات المتشابهة ---------- */
const openPayGroups = new Set(); // أسماء المجموعات اللي مفتوحة (ما تنسكر مع كل تحديث)

// يشيل الرقم بآخر الاسم: "مازوت 2" → "مازوت"
function normPayName(s) {
  return String(s)
    .replace(/[٠-٩]/g, d => '0123456789'['٠١٢٣٤٥٦٧٨٩'.indexOf(d)])
    .trim()
    .replace(/\s*[-#(]?\s*\d+\)?\s*$/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function paymentRow(item) {
  const li = document.createElement('li');
  li.className = 'item' + (item.done ? ' is-done' : '');

  const main = document.createElement('div');
  main.className = 'item-main';
  const name = document.createElement('span');
  name.className = 'item-name';
  name.textContent = item.label;
  main.appendChild(name);
  if (item.date) {
    const d = document.createElement('span');
    d.className = 'item-date';
    d.textContent = fmtDate(item.date);
    main.appendChild(d);
  }

  const amt = document.createElement('span');
  amt.className = 'item-amount ' + (item.amount < 0 ? 'neg' : 'pos');
  amt.textContent = signed(item.amount);

  li.append(paidCheck('payments', item), main, amt, itemActions('payments', item));
  return li;
}

function renderPaymentRow(item) {
  return isEditing('payments', item.id) ? financeEditRow('payments', item) : paymentRow(item);
}

function renderPaymentGroups(ul, list) {
  const map = new Map();
  list.forEach(item => {
    const gi = itemGroupKey(item);
    if (!gi) { ul.appendChild(renderPaymentRow(item)); return; }
    if (!map.has(gi.key)) map.set(gi.key, { name: gi.title, items: [] });
    map.get(gi.key).items.push(item);
  });

  map.forEach((g, key) => {
    const det = document.createElement('details');
    det.className = 'res-acc pay-group';
    det.open = openPayGroups.has(key);
    det.addEventListener('toggle', () => {
      if (det.open) openPayGroups.add(key);
      else openPayGroups.delete(key);
    });

    const sum = document.createElement('summary');
    const dot = document.createElement('span');
    dot.className = 'res-acc-dot';
    const title = document.createElement('span');
    title.className = 'res-acc-title';
    title.textContent = g.name;
    const meta = document.createElement('span');
    meta.className = 'res-acc-meta';
    const done = g.items.filter(x => x.done).length;
    meta.textContent = `${g.items.length} بنود · مدفوع ${done}/${g.items.length}`;
    const total = document.createElement('strong');
    total.className = 'res-acc-total';
    total.textContent = signed(net(g.items));
    const arrow = document.createElement('span');
    arrow.className = 'res-acc-arrow';
    arrow.textContent = '⌄';
    sum.append(dot, title, meta, total, arrow);

    const inner = document.createElement('ul');
    inner.className = 'item-list';
    g.items.forEach(item => inner.appendChild(renderPaymentRow(item)));

    det.append(sum, inner);
    ul.appendChild(det);
  });
}

const PRIO_ORDER = { 'عالية': 0, 'متوسطة': 1, 'منخفضة': 2 };

/* ---------- القصص: تجميع + فلترة ---------- */
const RESET_KEY = 'mezan-reset-date';

// مفتاح التجميع: أول كلمة بالاسم، بدون أرقام، و"بنزين سيارة" و"بنزين" يتجمعوا
const monthOf = iso => (iso ? iso.slice(0, 7) : '');
const weekOf = iso => (iso ? String(Math.ceil(Number(iso.slice(8, 10)) / 7)) : '');
const storySort = (a, b) =>
  Number(a.done) - Number(b.done) || (PRIO_ORDER[a.priority] ?? 1) - (PRIO_ORDER[b.priority] ?? 1);

// تطبيع للبحث والتجميع: يوحّد الهمزات والتاء المربوطة ويشيل الأرقام بالعربي
function normText(s) {
  return String(s)
    .replace(/[٠-٩]/g, d => '0123456789'['٠١٢٣٤٥٦٧٨٩'.indexOf(d)])
    .replace(/[إأآ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه')
    .toLowerCase().trim();
}

// التجميع تلقائي من اسم البند (الكود في آخر الملف)
function itemGroupKey(item) {
  const name = autoGroupName(item.label);
  return { key: 'a:' + name, title: name };
}

// قائمة الاقتراحات: كل المجموعات الموجودة (للفورم)
function fillGroupList() {
  let dl = document.getElementById('groupsList');
  if (!dl) {
    dl = document.createElement('datalist');
    dl.id = 'groupsList';
    document.body.appendChild(dl);
  }
  const names = [...new Set([...data.payments, ...data.stories]
    .map(x => String(x.group || '').trim()).filter(Boolean))].sort();
  dl.innerHTML = names.map(n => `<option value="${n.replace(/"/g, '&quot;')}"></option>`).join('');
}

// فلتر الشهر والأسبوع لكل قسم (المدفوعات، القصص)
const filterState = {
  payments: { month: '', week: '' },
  stories: { month: '', week: '' }
};

function matchesFilter(kind, item) {
  const f = filterState[kind];
  if (f.month && monthOf(item.date) !== f.month) return false;
  if (f.week && weekOf(item.date) !== f.week) return false;
  return true;
}

function ensureFilterBar(kind) {
  const ul = document.querySelector(`[data-list="${kind}"]`);
  if (!ul || document.getElementById(kind + 'Month')) return;
  const bar = document.createElement('div');
  bar.className = 'story-filter';
  bar.innerHTML =
    `<select id="${kind}Month" aria-label="الشهر"></select>` +
    `<select id="${kind}Week" aria-label="الأسبوع"></select>` +
    (kind === 'payments' ? `<span class="flt-total" id="paymentsTotal"></span>` : '');
  ul.parentNode.insertBefore(bar, ul);
  document.getElementById(kind + 'Month').addEventListener('change', e => {
    filterState[kind].month = e.target.value;
    filterState[kind].week = '';
    render();
  });
  document.getElementById(kind + 'Week').addEventListener('change', e => {
    filterState[kind].week = e.target.value;
    render();
  });
}

function fillFilter(kind, items) {
  const f = filterState[kind];
  const mSel = document.getElementById(kind + 'Month');
  const wSel = document.getElementById(kind + 'Week');
  if (!mSel || !wSel) return;

  const months = [...new Set(items.map(x => monthOf(x.date)).filter(Boolean))].sort().reverse();
  if (f.month && !months.includes(f.month)) { f.month = ''; f.week = ''; }
  mSel.innerHTML = '<option value="">كل الشهور</option>' +
    months.map(m => `<option value="${m}">${m}</option>`).join('');
  mSel.value = f.month;

  const weeks = f.month
    ? [...new Set(items.filter(x => monthOf(x.date) === f.month)
        .map(x => weekOf(x.date)).filter(Boolean))].sort()
    : [];
  if (f.week && !weeks.includes(f.week)) f.week = '';
  wSel.innerHTML = '<option value="">كل الأسابيع</option>' +
    weeks.map(w => `<option value="${w}">الأسبوع ${w}</option>`).join('');
  wSel.value = f.week;
  wSel.disabled = !f.month;
}

// حقل "على الناتج؟" داخل فورم القصص
(function ensureStoryBalanceField() {
  const form = document.querySelector('.add-form[data-type="stories"]');
  if (!form || form.querySelector('[name="onBalance"]')) return;
  const sel = document.createElement('select');
  sel.name = 'onBalance';
  sel.title = 'تنخصم من الناتج العام؟';
  sel.innerHTML = '<option value="no">خارج الناتج</option><option value="yes">على الناتج</option>';
  const pr = form.querySelector('[name="priority"]');
  if (pr) pr.after(sel); else form.appendChild(sel);
})();

(function ensureStoryStyle() {
  const st = document.createElement('style');
  st.textContent = `
    .story-filter { display: flex; gap: 8px; margin: 8px 0 12px; }
    .story-filter select {
      flex: 1; padding: 8px 10px; border-radius: 10px;
      border: 1px solid #cfe5da; background: #fff; font: inherit;
    }
    .story-filter select:disabled { opacity: .5; }
    .story-group {
      list-style: none; background: #fff; border: 1px solid #cfe5da;
      border-radius: 14px; padding: 10px; margin-bottom: 12px;
    }
    .story-group-head { font-weight: 800; color: #102820; padding: 4px 6px 8px; }
    .story-group-items { list-style: none; padding: 0; margin: 0; }
    .story-group-items > li { margin-bottom: 6px; }
    .bal-toggle {
      font: inherit; font-size: 12px; padding: 3px 10px; border-radius: 999px;
      border: 1px solid #cfe5da; background: #fff; color: #1b5e7e; cursor: pointer;
    }
    .bal-toggle.on { background: #1b5e7e; color: #fff; border-color: #1b5e7e; }
    .flt-total { font-weight: 700; color: #102820; align-self: center; white-space: nowrap; }
    .grp-btn { border: none; background: transparent; cursor: pointer; font-size: 14px; padding: 2px 4px; }
  `;
  document.head.appendChild(st);
})();

function renderStories() {
  const ul = document.querySelector('[data-list="stories"]');
  const empty = document.querySelector('[data-empty="stories"]');
  ensureFilterBar('stories');
  fillFilter('stories', data.stories);
  ul.innerHTML = '';

  const groups = new Map();
  data.stories.filter(x => matchesFilter('stories', x)).forEach(item => {
    const g = itemGroupKey(item) || { key: 'solo:' + item.id, title: item.label };
    if (!groups.has(g.key)) groups.set(g.key, { title: g.title, items: [] });
    groups.get(g.key).items.push(item);
  });

  groups.forEach(g => {
    g.items.sort(storySort);
    const card = document.createElement('li');
    card.className = 'story-group';

    const head = document.createElement('div');
    head.className = 'story-group-head';
    const done = g.items.filter(x => x.done).length;
    head.textContent = `${g.title} · ${done} من ${g.items.length} منجزة`;

    const inner = document.createElement('ul');
    inner.className = 'story-group-items';
    g.items.forEach(item => {
      inner.appendChild(isEditing('stories', item.id) ? storyEditRow(item) : storyRow(item));
    });

    card.append(head, inner);
    ul.appendChild(card);
  });

  empty.classList.toggle('hidden', data.stories.length > 0);
}

function storyRow(item) {
  const li = document.createElement('li');
  li.className = 'item task' + (item.done ? ' is-done' : '');

  const check = document.createElement('button');
  check.className = 'check' + (item.done ? ' on' : '');
  check.textContent = '✓';
  check.title = item.done ? 'إلغاء الإنجاز' : 'تم';
  check.addEventListener('click', () => {
    const before = { ...item };
    item.done = !item.done;
    saveData();
    if (item.done) celebrate('أنجزت المهمة! 🎉');
    sendEdit('stories', before, item);
    render();
  });

  const body = document.createElement('div');
  body.style.flex = '1';

  const name = document.createElement('div');
  name.className = 'item-name';
  name.textContent = item.label;

  const meta = document.createElement('div');
  meta.className = 'meta';
  const prio = document.createElement('span');
  prio.className = 'prio prio-' + (item.priority || 'متوسطة');
  prio.textContent = item.priority || 'متوسطة';
  meta.appendChild(prio);
  if (item.amount > 0) {
    const cost = document.createElement('span');
    cost.textContent = 'الكلفة: ' + fmt(item.amount);
    meta.appendChild(cost);
  }
  if (item.date) {
    const d = document.createElement('span');
    d.textContent = fmtDate(item.date);
    meta.appendChild(d);
  }
  const bal = document.createElement('button');
  bal.className = 'bal-toggle' + (item.onBalance ? ' on' : '');
  bal.textContent = item.onBalance ? '⚖ على الناتج' : '⚖ خارج الناتج';
  bal.title = 'تنخصم من الناتج العام؟';
  bal.addEventListener('click', () => {
    const before = { ...item };
    item.onBalance = !item.onBalance;
    saveData();
    sendEdit('stories', before, item);
    render();
  });
  meta.appendChild(bal);
  body.append(name, meta);

  li.append(check, body, itemActions('stories', item));
  return li;
}

/* ---------- تصفير الناتج (بدون حذف أي داتا) ---------- */
function resetDate() {
  return localStorage.getItem(RESET_KEY) || '';
}
function updateResetUI() {
  const anchor = document.querySelector('[data-summary="balance"]');
  if (!anchor) return;
  let btn = document.getElementById('resetBtn');
  if (!btn) {
    btn = document.createElement('button');
    btn.id = 'resetBtn';
    btn.className = 'btn-ghost';
    btn.addEventListener('click', () => {
      if (resetDate()) {
        localStorage.removeItem(RESET_KEY);
      } else {
        if (!confirm('تصفير الناتج: ما بيتحذف أي شي، بس الناتج بيبدأ من اليوم. تأكيد؟')) return;
        localStorage.setItem(RESET_KEY, todayISO());
      }
      render();
    });
    (anchor.closest('.panel') || anchor.parentElement).appendChild(btn);
  }
  btn.textContent = resetDate() ? '↩ إلغاء التصفير' : '⟲ تصفير الناتج';
}

function storyEditRow(item) {
  const li = document.createElement('li');
  li.className = 'item task editing';

  const check = document.createElement('span');
  check.className = 'check' + (item.done ? ' on' : '');
  check.textContent = '✓';

  const fields = document.createElement('div');
  fields.className = 'edit-fields';

  const label = document.createElement('input');
  label.type = 'text';
  label.value = item.label;
  label.maxLength = 80;
  label.className = 'edit-input';

  const cost = document.createElement('input');
  cost.type = 'number';
  cost.step = '0.01';
  cost.min = '0';
  cost.value = item.amount || '';
  cost.placeholder = 'الكلفة';
  cost.className = 'edit-input';

  const prio = document.createElement('select');
  prio.className = 'edit-input';
  ['عالية', 'متوسطة', 'منخفضة'].forEach(p => {
    const o = document.createElement('option');
    o.value = p;
    o.textContent = 'أولوية ' + p;
    if (p === (item.priority || 'متوسطة')) o.selected = true;
    prio.appendChild(o);
  });

  const date = document.createElement('input');
  date.type = 'date';
  date.value = item.date || todayISO();
  date.className = 'edit-input';

  const save = () => {
    const newLabel = label.value.trim();
    if (!newLabel) return;
    const newCost = parseFloat(cost.value) || 0;
    commitEdit('stories', item, {
      ...item,
      label: newLabel,
      amount: round2(Math.abs(newCost)),
      priority: prio.value,
      date: date.value || item.date
    });
  };

  bindEditKeys(label, save, cancelEdit);
  bindEditKeys(cost, save, cancelEdit);
  bindEditKeys(date, save, cancelEdit);

  fields.append(label, cost, prio, date);
  li.append(check, fields, editActions(save));
  setTimeout(() => label.focus(), 0);
  return li;
}

/* ---------- المجاميع ---------- */
function renderTotals(c) {
  const set = (sel, text) => document.querySelectorAll(sel).forEach(el => el.textContent = text);

  set('[data-total="income"]', signed(c.income));
  set('[data-total="payments"]', signed(c.payments));
  set('[data-total="debts"]', fmt(c.owed));
  set('[data-total="savings"]', fmt(c.savings));

  set('[data-summary="income"]', signed(c.income));
  set('[data-summary="payments"]', signed(c.payments));
  set('[data-summary="debts"]', fmt(c.owed));
  set('[data-summary="repaid"]', fmt(c.repaid));
  set('[data-summary="savings"]', fmt(c.savings));
  set('[data-summary="stories"]', fmt(c.stories));
  set('[data-summary="balance"]', signed(c.spendable));

  set('#balance', signed(c.spendable));
  set('[data-stat="cost"]', fmt(c.stories));

  const total = c.storiesTotal;
  const done = c.storiesDone;
  const pct = total ? Math.round((done / total) * 100) : 0;
  const bar = document.querySelector('[data-progress]');
  if (bar) bar.style.width = pct + '%';
  set('[data-progress-text]', `${done} من ${total} منجزة (${pct}%)`);
}

/* ---------- الرسم ---------- */
function render() {
  fillDates();
  fillGroupList();
  FINANCE.forEach(renderFinance);
  renderStories();
  const c = calc();
  renderTotals(c);
  updateResetUI();
  renderCorrBanner();
  window.mosahatiLast = c;
  document.dispatchEvent(new CustomEvent('mosahati:update', { detail: c }));
}

/* ---------- تصدير / استيراد / مسح / مزامنة ---------- */
document.getElementById('exportBtn').addEventListener('click', () => {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `mezan-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  URL.revokeObjectURL(url);
});

document.getElementById('importFile').addEventListener('change', e => {
  const file = e.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const parsed = JSON.parse(reader.result);
      const next = emptyData();

      FINANCE.forEach(type => {
        if (Array.isArray(parsed[type])) {
          next[type] = parsed[type]
            .filter(x => x && typeof x.label === 'string' && !isNaN(parseFloat(x.amount)))
            .map(x => ({
              id: x.id || newId(),
              label: x.label,
              amount: round2(parseFloat(x.amount)),
              done: false,
              date: x.date || ''
            }));
        }
      });
      if (Array.isArray(parsed.stories)) {
        next.stories = parsed.stories
          .filter(x => x && typeof x.label === 'string')
          .map(x => ({
            id: x.id || newId(),
            label: x.label,
            amount: round2(Math.abs(parseFloat(x.amount) || 0)),
            done: !!x.done,
            priority: x.priority || 'متوسطة',
            date: x.date || ''
          }));
      }

      if (!confirm('الاستيراد بيستبدل البيانات الحالية. متابعة؟')) return;
      data = next;
      editing = null;
      saveData();
      render();
    } catch (err) {
      alert('الملف مش صالح.');
      console.error(err);
    }
  };
  reader.readAsText(file);
  e.target.value = '';
});

document.getElementById('clearBtn').addEventListener('click', () => {
  if (!confirm('بدك تمسح كل البيانات من الموقع؟ ما في تراجع.')) return;
  data = emptyData();
  editing = null;
  saveData();
  render();
});

document.getElementById('syncBtn').addEventListener('click', () => pullFromSheet(true));

/* ---------- زر الدفع للمدفوعات ---------- */
function paidCheck(type, item) {
  const check = document.createElement('button');
  check.className = 'check' + (item.done ? ' on' : '');
  check.textContent = '✓';
  check.title = item.done ? 'إلغاء الدفع' : 'تم الدفع';
  check.addEventListener('click', () => {
    const before = { ...item };
    item.done = !item.done;
    saveData();
    if (item.done) celebrate('تم الدفع! 🎉');
    sendEdit(type, before, item);
    render();
  });
  return check;
}

/* ---------- احتفال ---------- */
function celebrate(message) {
  if (window.mezanSound) window.mezanSound.success();
  const colors = ['#10b981', '#a3e635', '#d1fae5', '#102820', '#ff7a1a', '#071512'];
  const host = document.createElement('div');
  host.className = 'confetti-host';

  for (let i = 0; i < 80; i++) {
    const p = document.createElement('span');
    p.className = 'confetti-piece';
    p.style.left = (Math.random() * 100) + 'vw';
    p.style.background = colors[i % colors.length];
    p.style.animationDelay = (Math.random() * 0.4) + 's';
    p.style.animationDuration = (1.6 + Math.random() * 1.2) + 's';
    host.appendChild(p);
  }

  const toast = document.createElement('div');
  toast.className = 'celebrate-toast';
  toast.textContent = message;
  host.appendChild(toast);

  document.body.appendChild(host);
  setTimeout(() => host.remove(), 2800);
}

/* ---------- المزامنة مع الجدول (الجدول هو المصدر) ---------- */
function setStatus(text) {
  const el = document.getElementById('syncStatus');
  if (el) el.textContent = text;
}

function normalizeFromSheet(d) {
  const withIds = (arr, prefix) => (arr || []).map((x, i) => ({
    id: prefix + i,
    label: x.label,
    amount: Number(x.amount) || 0,
    done: !!x.done,
    priority: x.priority || 'متوسطة',
    date: x.date || '',
    onBalance: !!x.onBalance,
    group: x.group || ''
  }));
  return {
    income: withIds(d.income, 'inc'),
    payments: withIds(d.payments, 'pay'),
    debts: withIds(d.debts, 'debt'),
    stories: withIds(d.stories, 'st'),
    savings: withIds(d.savings, 'sav')
  };
}

// قراءة من الجدول عبر <script> بدل fetch: بتشتغل على كل المتصفحات ومع أي CORS
function fetchSheetRead() {
  return new Promise((resolve, reject) => {
    const cb = 'mezanCb' + Date.now() + Math.floor(Math.random() * 1000);
    const s = document.createElement('script');
    const timer = setTimeout(() => { cleanup(); reject(new Error('انتهت المهلة')); }, 15000);
    function cleanup() {
      clearTimeout(timer);
      delete window[cb];
      s.remove();
    }
    window[cb] = j => { cleanup(); resolve(j); };
    s.onerror = () => { cleanup(); reject(new Error('الطلب ما وصل للجدول')); };
    s.src = SHEET_URL + '?action=read&callback=' + cb +
      '&token=' + encodeURIComponent(idToken || '');
    document.head.appendChild(s);
  });
}

async function pullFromSheet(manual) {
  if (!SHEET_ENABLED()) { setStatus('الجدول مش مربوط'); return; }
  // إذا الصفحة مقفلة وما في توكن، ما في شي نعمله
  if (!manual && editing) return;
  if (!idToken) { requireSignIn(); return; }

  // أول شي نفرّغ الطابور (لو فشل بسبب تسجيل الدخول، بيطلب تسجيل دخول)
  await flushOutbox();

  setStatus('⟳ جاري التحديث…');
  try {
    // هذا الطلب هو التحقق من الحساب: إذا نجح، نفتح الصفحة
    const j = await fetchSheetRead();
    if (j.error === 'unauthorized') { requireSignIn(); return; }
    if (!j.ok) throw new Error(j.error || 'خطأ');
    setLocked(false);

    // إذا فيه عناصر ما انرسلت، ما نكتب فوقها
    if (outbox.length) {
      setStatus(`⏳ ${outbox.length} عنصر بانتظار الإرسال، التحديث مؤجل`);
      return;
    }

    const d = j.data;
    // أول مرة: المدخرات المحلية (قبل ما تصير بالجدول) ما تضيع
    // الترحيل يصير مرة وحدة بس (أول مزامنة ناجحة)، عشان ما يرجع يضيف مدخرات انحذفت من الجدول
    const MIGRATED = 'mezan-savings-migrated';
    if (!localStorage.getItem(MIGRATED) && (!d.savings || !d.savings.length) && data.savings.length) {
      data.savings.forEach(s => sendToSheet('savings', s));
      d.savings = data.savings;
    }
    localStorage.setItem(MIGRATED, '1');

    editing = null;
    data = normalizeFromSheet(d);
    saveData();
    render();
    setStatus('✓ متزامن · ' + new Date().toLocaleTimeString('ar', { hour: '2-digit', minute: '2-digit' }));
  } catch (err) {
    console.error(err);
    setStatus('⚠ ما في اتصال بالجدول (' + err.message + ')، عم نعرض آخر نسخة محفوظة');
  }
}

function setupSync() {
  window.addEventListener('online', () => flushOutbox());
  pullFromSheet(true);
  setInterval(() => pullFromSheet(false), 60000);
  window.addEventListener('focus', () => pullFromSheet(false));
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) pullFromSheet(false);
  });
}

/* ---------- البداية ---------- */
render();
setupSync();

/* ---------- التجميع التلقائي حسب الكلمات ---------- */
function groupRules() {
  return [
    { name: 'غذائيات', words: ['خبز','فلافل','خيار','حليب','لحمة','دجاج','بيض','خضار','فواكه',
      'سوبرماركت','اكل','مطعم','شيبس','قهوة','كافيه','غالون','طعام','بندورة','بطاطا',
      'ساندويش','شاورما','بيتزا','عصير','سكر','رز','مكرونة','زيت','جبنة','لبنة'] },
    { name: 'سكن', words: ['أجار','ايجار','كهربا','كهرباء','مي','انترنت','غاز','صيانة بيت','شقة'] },
    { name: 'مواصلات', words: ['بنزين','مازوت','تاكسي','اوبر','سيارة','موقف','ميكانيك'] },
    { name: 'اشتراكات', words: ['نتفلكس','سبوتيفاي','اشتراك','شحن','خلوي','موبايل'] },
    { name: 'صحة', words: ['دوا','صيدلية','طبيب','مستشفى','تحليل','عيادة','فيتامين'] },
    { name: 'أقساط وديون', words: ['قسط','قرض','دين','سلفة','بنك'] },
    { name: 'ترفيه', words: ['سينما','عشاء','خروجة','نادي','رحلة','هدية'] }
  ];
}

function autoGroupName(label) {
  const text = normText(label).replace(/[\u064B-\u0652]/g, '');
  const tokens = text.split(/[\s,.\-\/()]+/).filter(Boolean);
  for (const rule of groupRules()) {
    const hit = rule.words.some(w => {
      const k = normText(w);
      if (k.includes(' ')) return text.includes(k);
      return tokens.some(t => t === k || (k.length > 3 && t.startsWith(k)));
    });
    if (hit) return rule.name;
  }
  return 'أخرى';
}

/* ---------- تصحيح الرصيد ---------- */
function showCorrNotice(msg) {
  const t = document.createElement('div');
  t.className = 'toast-warn';
  t.textContent = msg;
  document.body.appendChild(t);
  setTimeout(() => t.remove(), 6000);
}

function renderCorrBanner() {
  const el = document.getElementById('corrBanner');
  if (!el) return;
  const list = data.income.filter(x => String(x.label || '').startsWith('⚠️ تصحيح'));
  if (!list.length) { el.classList.add('hidden'); el.textContent = ''; return; }
  const net = round2(list.reduce((s, x) => s + Number(x.amount || 0), 0));
  el.textContent = `⚠️ فيه ${list.length} تصحيح مسجل على الرصيد (صافيه ${signed(net)})`;
  el.classList.remove('hidden');
}

(function setupCorrections() {
  const btn = document.getElementById('adjBtn');
  if (!btn) return;
  btn.addEventListener('click', () => {
    const raw = prompt('المبلغ (+ للإضافة، - للنقصان):');
    if (raw === null) return;
    const amount = parseFloat(raw.replace(/,/g, '').replace(/[−–]/g, '-'));
    if (!amount || isNaN(amount)) { alert('اكتب مبلغ صحيح'); return; }
    const reason = (prompt('السبب (اختياري):', 'تصحيح خطأ بالبرنامج') || '').trim()
      || 'تصحيح خطأ بالبرنامج';
    const item = {
      id: newId(), label: '⚠️ تصحيح: ' + reason,
      amount: round2(amount), done: false, date: todayISO()
    };
    data.income.push(item);
    saveData();
    sendToSheet('income', item);
    render();
    showCorrNotice(`انتبه: ${amount > 0 ? 'أضفت' : 'نقصت'} ${fmt(amount)} كتصحيح على الرصيد. التعديل محفوظ بالسجل.`);
  });
})();
