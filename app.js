/* ---------- الاتصال بجدول Google Sheets ---------- */
const SHEET_URL = 'https://script.google.com/macros/s/AKfycbzjHgz5NwHwlEtvYPPKrC1JketUquJu6Ja8WSvwG_tNp64IlyUxDb7LXPlr1Qs386U/exec';
const SHEET_SECRET = 'ضع-نفس-السر-اللي-بالسكريبت';

const SHEET_ENABLED = () => !!SHEET_URL && !SHEET_URL.startsWith('ضع');

function postToSheet(payload) {
  if (!SHEET_ENABLED()) return;
  fetch(SHEET_URL, {
    method: 'POST',
    mode: 'no-cors',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({ secret: SHEET_SECRET, ...payload })
  }).catch(err => console.error('فشل الإرسال للجدول', err));
}

function sendToSheet(type, item) {
  postToSheet({
    type,
    label: item.label,
    amount: item.amount,
    done: item.done,
    priority: item.priority || ''
  });
}

function sendEdit(type, oldItem, next) {
  if (type === 'savings') return; // المدخرات ما إلها مكان بالجدول
  postToSheet({
    action: 'edit',
    type,
    old: { label: oldItem.label, amount: oldItem.amount, done: !!oldItem.done, priority: oldItem.priority || '' },
    next: { label: next.label, amount: next.amount, done: !!next.done, priority: next.priority || '' }
  });
}

/* ---------- التخزين المحلي ---------- */
const STORAGE_KEY = 'mosahati-v1';
const FINANCE = ['income', 'payments', 'debts', 'savings'];

const emptyData = () => ({ income: [], payments: [], debts: [], stories: [], savings: [] });
let data = loadData();
let editing = null; // { type, id } للعنصر اللي عم نعدّله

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

/* ---------- الحساب ----------
   - المدخول والمدفوعات: بينخصموا فوراً.
   - الدين (+): متبقي علينا، ما بينخصم من الرصيد.
     السداد (−): بينخصم من الرصيد وبيقلّل المتبقي.
   - المدخرات: بتنخصم من الرصيد المتاح، وما بتتأثر بأي شي تاني.
*/
function calc() {
  const income = net(data.income);
  const payments = net(data.payments);
  const owed = net(data.debts);
  const repaid = round2(data.debts
    .filter(x => Number(x.amount) < 0)
    .reduce((s, x) => s + Math.abs(Number(x.amount)), 0));
  const savings = net(data.savings);
  const spendable = round2(income - payments - repaid - savings);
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
const TAB_ORDER = ['income', 'payments', 'savings', 'stories', 'debts', 'results'];

tabs.forEach(tab => tab.addEventListener('click', () => {
  const prev = (document.querySelector('.tab.active') || {}).dataset?.tab;
  const next = tab.dataset.tab;
  const changed = prev !== next;

  editing = null;
  tabs.forEach(t => t.classList.remove('active'));
  panels.forEach(p => p.classList.remove('active', 'enter-next', 'enter-prev'));
  tab.classList.add('active');

  const panel = document.getElementById(next);
  panel.classList.add('active');

  if (changed) {
    const dir = TAB_ORDER.indexOf(next) > TAB_ORDER.indexOf(prev) ? 'enter-next' : 'enter-prev';
    void panel.offsetWidth; // إعادة تشغيل الأنيميشن
    panel.classList.add(dir, 'animating');
    setTimeout(() => panel.classList.remove('animating', dir), 800);
    if (window.mezanSound) window.mezanSound.tick();
  }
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

    let item;
    if (type === 'stories') {
      const cost = parseFloat(form.querySelector('[name="cost"]').value) || 0;
      const priority = form.querySelector('[name="priority"]').value;
      item = { id: newId(), label, amount: round2(Math.abs(cost)), done: false, priority };
      data.stories.push(item);
    } else {
      const raw = parseFloat(form.querySelector('[name="amount"]').value);
      if (isNaN(raw)) return;
      const signEl = form.querySelector('[name="sign"]');
      const sign = signEl ? (Number(signEl.value) || 1) : 1;
      item = { id: newId(), label, amount: round2(Math.abs(raw) * sign), done: false };
      data[type].push(item);
    }

    saveData();
    if (type !== 'savings') sendToSheet(type, item);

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
    if (!confirm('حذف هالعنصر؟')) return;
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

  data[type].forEach(item => {
    if (isEditing(type, item.id)) {
      ul.appendChild(financeEditRow(type, item));
      return;
    }

    const li = document.createElement('li');
    li.className = 'item';

    const name = document.createElement('span');
    name.className = 'item-name';
    name.textContent = item.label;

    const amt = document.createElement('span');
    amt.className = 'item-amount ' + (item.amount < 0 ? 'neg' : 'pos');
    amt.textContent = signed(item.amount);

    if (type === 'payments') {
      li.classList.toggle('is-done', !!item.done);
      li.append(paidCheck(type, item), name, amt, itemActions(type, item));
    } else {
      li.append(name, amt, itemActions(type, item));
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

  const save = () => {
    const newLabel = label.value.trim();
    const newAmount = parseFloat(amount.value);
    if (!newLabel || isNaN(newAmount)) return;
    commitEdit(type, item, { ...item, label: newLabel, amount: round2(newAmount) });
  };

  bindEditKeys(label, save, cancelEdit);
  bindEditKeys(amount, save, cancelEdit);

  li.append(label, amount, editActions(save));
  setTimeout(() => label.focus(), 0);
  return li;
}

/* ---------- عرض المهام ---------- */
const PRIO_ORDER = { 'عالية': 0, 'متوسطة': 1, 'منخفضة': 2 };

function renderStories() {
  const ul = document.querySelector('[data-list="stories"]');
  const empty = document.querySelector('[data-empty="stories"]');
  ul.innerHTML = '';

  const sorted = [...data.stories].sort((a, b) =>
    Number(a.done) - Number(b.done) || (PRIO_ORDER[a.priority] ?? 1) - (PRIO_ORDER[b.priority] ?? 1)
  );

  sorted.forEach(item => {
    if (isEditing('stories', item.id)) {
      ul.appendChild(storyEditRow(item));
      return;
    }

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
    body.append(name, meta);

    li.append(check, body, itemActions('stories', item));
    ul.appendChild(li);
  });

  empty.classList.toggle('hidden', data.stories.length > 0);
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

  const save = () => {
    const newLabel = label.value.trim();
    if (!newLabel) return;
    const newCost = parseFloat(cost.value) || 0;
    commitEdit('stories', item, {
      ...item,
      label: newLabel,
      amount: round2(Math.abs(newCost)),
      priority: prio.value
    });
  };

  bindEditKeys(label, save, cancelEdit);
  bindEditKeys(cost, save, cancelEdit);

  fields.append(label, cost, prio);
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
  FINANCE.forEach(renderFinance);
  renderStories();
  const c = calc();
  renderTotals(c);
  window.mosahatiLast = c;
  document.dispatchEvent(new CustomEvent('mosahati:update', { detail: c }));
}

/* ---------- تصدير / استيراد / مسح ---------- */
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
              done: false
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
            priority: x.priority || 'متوسطة'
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
  if (!confirm('بدك تمسح كل البيانات؟ ما في تراجع.')) return;
  data = emptyData();
  editing = null;
  saveData();
  render();
});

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

/* ---------- البداية ---------- */
render();
