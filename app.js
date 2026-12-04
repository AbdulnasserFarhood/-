/* ---------- الاتصال بجدول Google Sheets ---------- */
const SHEET_URL = 'https://script.google.com/macros/s/AKfycbzjHgz5NwHwlEtvYPPKrC1JketUquJu6Ja8WSvwG_tNp64IlyUxDb7LXPlr1Qs386U/exec';
const SHEET_SECRET = 'ضع-نفس-السر-اللي-بالسكريبت';

function sendToSheet(type, item) {
  if (!SHEET_URL || SHEET_URL.startsWith('ضع')) return;
  fetch(SHEET_URL, {
    method: 'POST',
    mode: 'no-cors',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({
      secret: SHEET_SECRET,
      type,
      label: item.label,
      amount: item.amount,
      done: item.done,
      priority: item.priority || ''
    })
  }).catch(err => console.error('فشل الإرسال للجدول', err));
}

/* ---------- التخزين المحلي ---------- */
const STORAGE_KEY = 'mosahati-v1';
const FINANCE = ['income', 'payments', 'debts', 'savings'];

const emptyData = () => ({ income: [], payments: [], debts: [], stories: [], savings: [] });
let data = loadData();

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

/* ---------- الحساب ----------
   - المدخول والمدفوعات: بينخصموا فوراً.
   - الدين: المبلغ المضاف (+) بيظهر "متبقي علينا" ومش بينخصم من الرصيد.
     بس لما نسدد (−) بينخصم السداد من الرصيد ويقلّ المتبقي.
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
tabs.forEach(tab => tab.addEventListener('click', () => {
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

/* ---------- عرض المالية ---------- */
function renderFinance(type) {
  const ul = document.querySelector(`[data-list="${type}"]`);
  const empty = document.querySelector(`[data-empty="${type}"]`);
  if (!ul) return;
  ul.innerHTML = '';

  data[type].forEach(item => {
    const li = document.createElement('li');
    li.className = 'item';

    const name = document.createElement('span');
    name.className = 'item-name';
    name.textContent = item.label;

    const amt = document.createElement('span');
    amt.className = 'item-amount ' + (item.amount < 0 ? 'neg' : 'pos');
    amt.textContent = signed(item.amount);

    const actions = document.createElement('div');
    actions.className = 'item-actions';
    actions.appendChild(deleteBtn(() => {
      data[type] = data[type].filter(x => x.id !== item.id);
    }));

    li.append(name, amt, actions);
    ul.appendChild(li);
  });

  if (empty) empty.classList.toggle('hidden', data[type].length > 0);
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
    const li = document.createElement('li');
    li.className = 'item task' + (item.done ? ' is-done' : '');

    const check = document.createElement('button');
    check.className = 'check' + (item.done ? ' on' : '');
    check.textContent = '✓';
    check.title = item.done ? 'إلغاء الإنجاز' : 'تم';
    check.addEventListener('click', () => {
      item.done = !item.done;
      saveData();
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

    const actions = document.createElement('div');
    actions.className = 'item-actions';
    actions.appendChild(deleteBtn(() => {
      data.stories = data.stories.filter(x => x.id !== item.id);
    }));

    li.append(check, body, actions);
    ul.appendChild(li);
  });

  empty.classList.toggle('hidden', data.stories.length > 0);
}

function deleteBtn(removeFn) {
  const del = document.createElement('button');
  del.className = 'icon-btn del';
  del.textContent = '✕';
  del.title = 'حذف';
  del.addEventListener('click', () => {
    if (!confirm('حذف هالعنصر؟')) return;
    removeFn();
    saveData();
    render();
  });
  return del;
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
  a.download = `mosahati-${new Date().toISOString().slice(0, 10)}.json`;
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
  saveData();
  render();
});

/* ---------- البداية ---------- */
render();
