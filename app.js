'use strict';
/* نظّام — منطق التطبيق */

/* ---------------- helpers ---------------- */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = n => String(n).padStart(2, '0');
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

const AR_DAYS = ['الأحد', 'الاتنين', 'التلات', 'الأربع', 'الخميس', 'الجمعة', 'السبت'];
const AR_DAYS_SHORT = ['حد', 'اتن', 'تلت', 'أربع', 'خميس', 'جمعة', 'سبت'];
const AR_MONTHS = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
const REP_LABEL = { none: '', daily: 'كل يوم', weekly: 'كل أسبوع', monthly: 'كل شهر', yearly: 'كل سنة' };
const BYDAY = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];
const CATS = {
  out: ['أكل', 'مواصلات', 'فواتير', 'شغل', 'تسويق', 'ترفيه', 'صحة', 'تانية'],
  in: ['شغل', 'تحويل', 'بيع', 'تانية'],
  save: ['تحويش', 'تانية']
};
const KIND_LABEL = { in: 'دخل', out: 'صرفت', save: 'حوشت' };

const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const hm = d => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
const todayKey = () => ymd(new Date());
const monthKey = () => todayKey().slice(0, 7);
const dateFromKey = k => { const p = String(k).split('-').map(Number); return new Date(p[0], p[1] - 1, p[2]); };
const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
const startOf = d => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; };
const dayDiff = (a, b) => Math.round((startOf(a) - startOf(b)) / 86400000);

function fmtTime(t) {
  if (!t) return '';
  const p = String(t).split(':').map(Number);
  let h = p[0], m = p[1] || 0;
  const ap = h >= 12 ? 'م' : 'ص';
  h = h % 12 || 12;
  return `${h}:${pad(m)} ${ap}`;
}
function dayLabel(key) {
  const d = dateFromKey(key);
  const diff = dayDiff(d, new Date());
  if (diff === 0) return 'النهاردة';
  if (diff === 1) return 'بكرة';
  if (diff === 2) return 'بعد بكرة';
  if (diff === -1) return 'امبارح';
  if (diff < -1) return `متأخرة ${Math.abs(diff)} يوم`;
  return `${AR_DAYS[d.getDay()]} ${d.getDate()} ${AR_MONTHS[d.getMonth()]}`;
}
const nf = new Intl.NumberFormat('ar-EG-u-nu-latn', { maximumFractionDigits: 2 });
const money = n => nf.format(Math.round(Number(n || 0) * 100) / 100) + ' ج.م';

/* ---------------- store ---------------- */
const KEY = 'nazzam.v1';
const blank = () => ({ v: 1, tasks: [], tx: [], rem: [], fired: {} });
let db = blank();
try {
  const raw = localStorage.getItem(KEY);
  if (raw) db = Object.assign(blank(), JSON.parse(raw));
} catch (e) { /* أول تشغيل */ }
function save() {
  try { localStorage.setItem(KEY, JSON.stringify(db)); }
  catch (e) { toast('مساحة التخزين على الجهاز امتلت'); }
}

const state = { view: 'today', tRepeat: 'none', mKind: 'out', mCat: '', remMode: 'fixed', remDays: null, moneyRange: 'month', taskEditId: null, moneyEditId: null, remEditId: null, timeRemId: null };

/* ---------------- task helpers ---------------- */
const dueKey = t => (t.due ? t.due.slice(0, 10) : null);
const dueTime = t => (t.due && t.due.length > 10 ? t.due.slice(11, 16) : null);
const active = () => db.tasks.filter(t => !t.done);
const overdue = () => active().filter(t => dueKey(t) && dueKey(t) < todayKey());
const todayTasks = () => active().filter(t => dueKey(t) === todayKey());
const laterTasks = () => active().filter(t => dueKey(t) && dueKey(t) > todayKey()).sort((a, b) => a.due.localeCompare(b.due));
const undated = () => active().filter(t => !dueKey(t));
const doneTasks = () => db.tasks.filter(t => t.done).sort((a, b) => (b.doneAt || 0) - (a.doneAt || 0));

function remTimeFor(r, key) {
  if (r.mode === 'fixed') return r.time || null;
  return (r.todayTime && r.todayTime.date === key) ? r.todayTime.time : null;
}
function remActiveOn(r, key) {
  const wd = dateFromKey(key).getDay();
  return !r.days || !r.days.length || r.days.indexOf(wd) > -1;
}
function remsToday() {
  const k = todayKey();
  return db.rem.filter(r => remActiveOn(r, k))
    .sort((a, b) => (remTimeFor(a, k) || '99:99').localeCompare(remTimeFor(b, k) || '99:99'));
}
function daysLabel(r) {
  if (!r.days || !r.days.length || r.days.length === 7) return 'كل يوم';
  return r.days.slice().sort().map(d => AR_DAYS_SHORT[d]).join(' · ');
}

/* ---------------- recurrence ---------------- */
function nextDue(due, repeat) {
  if (!due || repeat === 'none') return null;
  const time = due.length > 10 ? due.slice(11, 16) : null;
  const d = due.length > 10 ? new Date(due) : dateFromKey(due.slice(0, 10));
  if (repeat === 'daily') d.setDate(d.getDate() + 1);
  else if (repeat === 'weekly') d.setDate(d.getDate() + 7);
  else if (repeat === 'monthly') d.setMonth(d.getMonth() + 1);
  else if (repeat === 'yearly') d.setFullYear(d.getFullYear() + 1);
  return ymd(d) + (time ? 'T' + time : '');
}

/* ---------------- render ---------------- */
function render() {
  renderHero();
  const v = $('#view');
  if (state.view === 'today') v.innerHTML = viewToday();
  else if (state.view === 'tasks') v.innerHTML = viewTasks();
  else if (state.view === 'money') v.innerHTML = viewMoney();
  else v.innerHTML = viewRem();
  $$('#tabbar button').forEach(b => b.classList.toggle('is-on', b.dataset.view === state.view));
  updateBadge();
}

function renderHero() {
  const eb = $('#heroEyebrow'), ti = $('#heroTitle'), st = $('#heroStat'), bar = $('#heroBar');
  const now = new Date();
  const dateStr = `${AR_DAYS[now.getDay()]} ${now.getDate()} ${AR_MONTHS[now.getMonth()]}`;
  bar.classList.remove('is-empty');
  if (state.view === 'today') {
    eb.textContent = dateStr;
    ti.textContent = 'النهاردة';
    const due = todayTasks().length + overdue().length;
    const rems = remsToday().length;
    const doneToday = db.tasks.filter(t => t.done && t.doneAt && ymd(new Date(t.doneAt)) === todayKey()).length;
    const total = due + doneToday;
    if (total === 0 && rems === 0) {
      st.innerHTML = 'مفيش حاجة عليك النهاردة. استمتع بيومك.';
      bar.classList.add('is-empty');
    } else {
      st.innerHTML = `خلصت <b>${doneToday}</b> من <b>${total}</b>${rems ? ` · <b>${rems}</b> تذكير` : ''}`;
      bar.querySelector('span').style.width = total ? Math.round((doneToday / total) * 100) + '%' : '0%';
    }
  } else if (state.view === 'tasks') {
    eb.textContent = 'المهام';
    ti.textContent = 'مهامك';
    const a = active().length, d = db.tasks.length - a;
    st.innerHTML = `<b>${a}</b> مفتوحة · <b>${d}</b> خلصت`;
    bar.classList.add('is-empty');
  } else if (state.view === 'money') {
    eb.textContent = state.moneyRange === 'month' ? AR_MONTHS[now.getMonth()] + ' ' + now.getFullYear() : 'كل الفلوس';
    ti.textContent = 'الفلوس';
    const list = txInRange();
    const inc = sum(list, 'in'), out = sum(list, 'out'), sav = sum(list, 'save');
    st.innerHTML = `دخل <b>${money(inc)}</b> · صرفت <b>${money(out)}</b> · حوشت <b>${money(sav)}</b>`;
    bar.classList.add('is-empty');
  } else {
    eb.textContent = 'التذكيرات';
    ti.textContent = 'تذكيراتك';
    const on = notifState();
    st.innerHTML = `<b>${db.rem.length}</b> تذكير · ${on === 'granted' ? 'التنبيهات شغالة' : on === 'unsupported' ? 'التنبيهات جوه التطبيق بس' : 'التنبيهات مقفولة'}`;
    bar.classList.add('is-empty');
  }
  const bell = $('#bellBtn');
  bell.classList.toggle('is-on', notifState() === 'granted');
}

/* ---------------- views ---------------- */
function taskRow(t) {
  const k = dueKey(t);
  const time = dueTime(t);
  const bits = [];
  if (k) bits.push(`<span class="${k < todayKey() ? 'late' : ''}">${dayLabel(k)}</span>`);
  if (time) bits.push(`<span>${fmtTime(time)}</span>`);
  if (t.repeat && t.repeat !== 'none') bits.push(`<span>${REP_LABEL[t.repeat]}</span>`);
  if (t.note) bits.push(`<span>${esc(t.note)}</span>`);
  return `<li class="row ${t.done ? 'is-done' : ''}">
    <button class="tick" type="button" data-act="toggle" data-id="${t.id}" aria-label="خلاص">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7"/></svg>
    </button>
    <div class="row-main" data-act="edit" data-id="${t.id}" role="button" tabindex="0">
      <p class="row-title">${esc(t.title)}</p>
      <p class="row-meta">${bits.join('<i class="dot"></i>')}</p>
    </div>
  </li>`;
}
function remRow(r, key) {
  const time = remTimeFor(r, key);
  const chip = time
    ? `<span class="time-chip">${fmtTime(time)}</span>`
    : `<button class="time-chip is-empty" type="button" data-act="rem-time" data-id="${r.id}">حدّد وقت</button>`;
  return `<li class="row">
    ${chip}
    <div class="row-main" data-act="rem-edit" data-id="${r.id}" role="button" tabindex="0">
      <p class="row-title">${esc(r.title)}</p>
      <p class="row-meta"><span>${r.mode === 'fixed' ? 'وقت ثابت' : 'وقت متغيّر'}</span><i class="dot"></i><span>${daysLabel(r)}</span></p>
    </div>
  </li>`;
}
function emptyCard(title, sub) {
  return `<div class="card"><div class="empty"><strong>${esc(title)}</strong><p>${esc(sub)}</p></div></div>`;
}

function viewToday() {
  const k = todayKey();
  const rems = remsToday();
  const late = overdue();
  const today = todayTasks();
  let h = '';
  if (rems.length) {
    h += `<div class="section-head"><h2>تذكيرات النهاردة</h2><span>${rems.length}</span></div>
    <div class="card"><ul class="list">${rems.map(r => remRow(r, k)).join('')}</ul></div>`;
  }
  if (late.length) {
    h += `<div class="section-head"><h2>متأخرة</h2><span>${late.length}</span></div>
    <div class="card"><ul class="list">${late.map(taskRow).join('')}</ul></div>`;
  }
  if (today.length) {
    h += `<div class="section-head"><h2>مهام النهاردة</h2><span>${today.length}</span></div>
    <div class="card"><ul class="list">${today.map(taskRow).join('')}</ul></div>`;
  }
  if (!h) {
    const up = laterTasks().length;
    h = emptyCard('مفيش حاجة عليك النهاردة',
      up ? `بس عندك ${up} ${up === 1 ? 'مهمة جاية' : 'مهام جاية'} في الأيام اللي جاية.` : 'اضغط + وضيف مهمة أو تذكير.');
  } else {
    const doneToday = db.tasks.filter(t => t.done && t.doneAt && ymd(new Date(t.doneAt)) === k);
    if (doneToday.length) {
      h += `<div class="section-head"><h2>خلصت النهاردة</h2><span>${doneToday.length}</span></div>
      <div class="card"><ul class="list">${doneToday.map(taskRow).join('')}</ul></div>`;
    }
  }
  return h;
}

function viewTasks() {
  const late = overdue(), today = todayTasks(), later = laterTasks(), none = undated(), done = doneTasks();
  let h = '';
  const groups = [['متأخرة', late], ['النهاردة', today], ['بكرة وأبعد', later], ['من غير ميعاد', none]];
  let any = false;
  for (const [label, arr] of groups) {
    if (!arr.length) continue;
    any = true;
    h += `<div class="section-head"><h2>${label}</h2><span>${arr.length}</span></div>
    <div class="card"><ul class="list">${arr.map(taskRow).join('')}</ul></div>`;
  }
  if (!any) h = emptyCard('مفيش مهام مفتوحة', 'ضيف مهمة من الزرار اللي تحت.');
  if (done.length) {
    h += `<div class="section-head"><h2>خلصت</h2><span>${done.length}</span></div>
    <div class="card"><ul class="list">${done.slice(0, 30).map(taskRow).join('')}</ul></div>`;
  }
  return h;
}

const txInRange = () => {
  const mk = monthKey();
  return db.tx.filter(t => state.moneyRange === 'all' || String(t.date).slice(0, 7) === mk)
    .slice().sort((a, b) => String(b.date).localeCompare(String(a.date)) || (b.createdAt || 0) - (a.createdAt || 0));
};
const sum = (list, kind) => list.filter(t => t.kind === kind).reduce((s, t) => s + Number(t.amount || 0), 0);

function viewMoney() {
  const list = txInRange();
  const inc = sum(list, 'in'), out = sum(list, 'out'), sav = sum(list, 'save');
  const left = inc - out - sav;
  let h = `<div class="card sum">
    <p class="sum-label">${state.moneyRange === 'month' ? 'فاضل من شهر ' + AR_MONTHS[new Date().getMonth()] : 'الرصيد الكلي'}</p>
    <p class="sum-big ${left < 0 ? 'neg' : ''}">${money(left)}</p>
    <div class="sum-grid">
      <div class="sum-cell in"><span>داخل</span><b>${money(inc)}</b></div>
      <div class="sum-cell out"><span>خارج</span><b>${money(out)}</b></div>
      <div class="sum-cell save"><span>مدخرات</span><b>${money(sav)}</b></div>
    </div>
  </div>`;
  h += `<div class="seg" id="moneyRange">
    <button type="button" data-range="month" class="${state.moneyRange === 'month' ? 'is-on' : ''}">الشهر ده</button>
    <button type="button" data-range="all" class="${state.moneyRange === 'all' ? 'is-on' : ''}">كل الفلوس</button>
  </div>`;
  if (!list.length) {
    h += emptyCard('مفيش حركات لسه', 'اضغط + وسجّل أول مصروف أو دخل.');
    return h;
  }
  const byCat = {};
  list.filter(t => t.kind === 'out').forEach(t => { const c = t.cat || 'تانية'; byCat[c] = (byCat[c] || 0) + Number(t.amount || 0); });
  const cats = Object.entries(byCat).sort((a, b) => b[1] - a[1]).slice(0, 4);
  if (cats.length) {
    h += `<div class="section-head"><h2>صرفت على إيه</h2><span></span></div><div class="card">`;
    for (const [c, v] of cats) {
      const pct = out > 0 ? Math.round((v / out) * 100) : 0;
      h += `<div class="cat-row"><div class="cat-line"><span>${esc(c)}</span><b>${money(v)} · ${pct}%</b></div>
        <div class="cat-bar"><span style="width:${pct}%"></span></div></div>`;
    }
    h += `</div>`;
  }
  h += `<div class="section-head"><h2>الحركات</h2><span>${list.length}</span></div><div class="card"><ul class="list">`;
  for (const t of list) {
    const sign = t.kind === 'in' ? '+' : '−';
    const icon = t.kind === 'in' ? '↓' : t.kind === 'save' ? '◆' : '↑';
    h += `<li class="row" data-act="tx-edit" data-id="${t.id}" role="button" tabindex="0">
      <span class="tx-icon ${t.kind}">${icon}</span>
      <div class="row-main">
        <p class="row-title">${esc(t.note || t.cat || KIND_LABEL[t.kind])}</p>
        <p class="row-meta"><span>${esc(t.cat || KIND_LABEL[t.kind])}</span><i class="dot"></i><span>${dayLabel(String(t.date).slice(0, 10))}</span></p>
      </div>
      <span class="tx-amt ${t.kind}" dir="ltr">${sign}${nf.format(Number(t.amount || 0))}</span>
    </li>`;
  }
  h += `</ul></div>`;
  return h;
}

function viewRem() {
  let h = '';
  if (!db.rem.length) {
    h += emptyCard('مفيش تذكيرات', 'ضيف تذكير بوقت ثابت أو متغيّر.');
  } else {
    const k = todayKey();
    h += `<div class="section-head"><h2>كل التذكيرات</h2><span>${db.rem.length}</span></div>
    <div class="card"><ul class="list">${db.rem.map(r => remRow(r, k)).join('')}</ul></div>`;
  }
  h += `<div class="card" style="padding:16px">
    <p class="hint" style="margin:0 0 12px">التطبيق مقفول مش بيرن على الآيفون لوحده. صدّر التذكيرات لتقويم الآيفون، والتقويم هو اللي ينبّهك في معادها بالظبط.</p>
    <button class="btn primary" type="button" data-act="export" style="width:100%">صدّر لتقويم الآيفون (.ics)</button>
  </div>`;
  return h;
}

/* ---------------- notifications ---------------- */
function notifState() {
  if (!('Notification' in window)) return 'unsupported';
  if (Notification.permission === 'granted') return 'granted';
  if (Notification.permission === 'denied') return 'denied';
  return 'default';
}
function fire(title, body) {
  toast(title);
  try {
    if (notifState() === 'granted' && navigator.serviceWorker) {
      navigator.serviceWorker.ready.then(reg => reg.showNotification(title, {
        body: body || 'نظّام', icon: 'icon-192.png', badge: 'icon-192.png', tag: 'nazzam-' + Date.now()
      })).catch(() => { });
    }
  } catch (e) { }
  try { if (navigator.vibrate) navigator.vibrate(180); } catch (e) { }
}
function checkDue() {
  const now = new Date();
  const k = ymd(now);
  const t = hm(now);
  let changed = false;
  db.fired = db.fired || {};
  for (const r of db.rem) {
    if (!remActiveOn(r, k)) continue;
    if (remTimeFor(r, k) !== t) continue;
    const key = 'r:' + r.id + ':' + k + ':' + t;
    if (db.fired[key]) continue;
    db.fired[key] = 1; changed = true;
    fire(r.title, 'تذكير في ' + fmtTime(t));
  }
  for (const task of db.tasks) {
    if (task.done || dueKey(task) !== k || dueTime(task) !== t) continue;
    const key = 't:' + task.id + ':' + k + ':' + t;
    if (db.fired[key]) continue;
    db.fired[key] = 1; changed = true;
    fire(task.title, 'ميعاد المهمة دلوقتي');
  }
  if (changed) {
    const keys = Object.keys(db.fired);
    if (keys.length > 200) keys.slice(0, keys.length - 200).forEach(x => delete db.fired[x]);
    save();
    updateBadge();
  }
}
function updateBadge() {
  try {
    const n = active().filter(t => dueKey(t) && dueKey(t) <= todayKey()).length;
    if (n && navigator.setAppBadge) navigator.setAppBadge(n);
    else if (navigator.clearAppBadge) navigator.clearAppBadge();
  } catch (e) { }
}

/* ---------------- sheets ---------------- */
let openEl = null;
function openSheet(el) {
  const tst = $('#toast');
  if (tst) tst.hidden = true;
  if (openEl) openEl.hidden = true;
  el.hidden = false;
  $('#scrim').hidden = false;
  openEl = el;
  document.body.style.overflow = 'hidden';
}
function closeSheet() {
  if (openEl) { openEl.hidden = true; openEl = null; }
  $('#scrim').hidden = true;
  document.body.style.overflow = '';
}

/* --- task sheet --- */
function setRepeat(rep) {
  state.tRepeat = rep;
  $$('#tRepeatChips .chip').forEach(c => c.classList.toggle('is-on', c.dataset.rep === rep));
}
function syncDateChips() {
  const val = $('#tDate').value;
  const diff = val ? dayDiff(dateFromKey(val), new Date()) : null;
  $$('#tDateChips .chip').forEach(c => {
    const d = c.dataset.days;
    c.classList.toggle('is-on', d === 'none' ? !val : (val && Number(d) === diff));
  });
}
function openTaskSheet(id) {
  state.taskEditId = id || null;
  const t = id ? db.tasks.find(x => x.id === id) : null;
  $('#taskSheetTitle').textContent = t ? 'تعديل المهمة' : 'مهمة جديدة';
  $('#tTitle').value = t ? t.title : '';
  $('#tNote').value = t ? (t.note || '') : '';
  $('#tDate').value = t && t.due ? t.due.slice(0, 10) : todayKey();
  $('#tTime').value = t && t.due && t.due.length > 10 ? t.due.slice(11, 16) : '';
  setRepeat(t ? (t.repeat || 'none') : 'none');
  syncDateChips();
  $('#tDelete').hidden = !t;
  openSheet($('#taskSheet'));
  if (!t) setTimeout(() => { try { $('#tTitle').focus(); } catch (e) { } }, 220);
}

/* --- money sheet --- */
function buildCats() {
  const wrap = $('#mCats');
  wrap.innerHTML = CATS[state.mKind].map(c => `<button type="button" class="chip ${state.mCat === c ? 'is-on' : ''}" data-cat="${esc(c)}">${esc(c)}</button>`).join('');
  if (!state.mCat || CATS[state.mKind].indexOf(state.mCat) < 0) {
    state.mCat = CATS[state.mKind][0];
    $$('#mCats .chip').forEach((b, i) => b.classList.toggle('is-on', i === 0));
  }
}
function setKind(k) {
  state.mKind = k;
  state.mCat = '';
  $$('#mKind button').forEach(b => b.classList.toggle('is-on', b.dataset.kind === k));
  buildCats();
}
function openMoneySheet(id) {
  state.moneyEditId = id || null;
  const t = id ? db.tx.find(x => x.id === id) : null;
  $('#mAmount').value = t ? t.amount : '';
  $('#mNote').value = t ? (t.note || '') : '';
  $('#mDate').value = t ? String(t.date).slice(0, 10) : todayKey();
  state.mCat = t ? t.cat : '';
  setKind(t ? t.kind : 'out');
  if (t) { state.mCat = t.cat; buildCats(); }
  $('#mDelete').hidden = !t;
  openSheet($('#moneySheet'));
  if (!t) setTimeout(() => { try { $('#mAmount').focus(); } catch (e) { } }, 220);
}

/* --- reminder sheet --- */
function setRemMode(m) {
  state.remMode = m;
  $$('#rMode button').forEach(b => b.classList.toggle('is-on', b.dataset.mode === m));
  $('#rTimeField').style.display = m === 'fixed' ? '' : 'none';
  $('#rModeHint').textContent = m === 'fixed'
    ? 'الثابت بيرن كل يوم في نفس الساعة.'
    : 'المتغيّر إنت اللي تحدده كل يوم من شاشة النهاردة.';
}
function setRemDays(days) {
  state.remDays = days;
  $$('#rDays .chip').forEach(c => {
    const d = c.dataset.day;
    const on = d === 'all' ? (!days || !days.length) : !!(days && days.indexOf(Number(d)) > -1);
    c.classList.toggle('is-on', on);
  });
}
function openRemSheet(id) {
  state.remEditId = id || null;
  const r = id ? db.rem.find(x => x.id === id) : null;
  $('#rTitle').value = r ? r.title : '';
  $('#rTime').value = r ? (r.time || '') : '09:00';
  setRemMode(r ? r.mode : 'fixed');
  setRemDays(r && r.days ? r.days.slice() : null);
  $('#rDelete').hidden = !r;
  openSheet($('#remSheet'));
  if (!r) setTimeout(() => { try { $('#rTitle').focus(); } catch (e) { } }, 220);
}

/* ---------------- toast ---------------- */
let toastTimer = null;
function toast(msg, actionLabel, actionFn) {
  const el = $('#toast');
  el.innerHTML = `<span>${esc(msg)}</span>`;
  if (actionLabel) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = actionLabel;
    b.onclick = () => { el.hidden = true; actionFn(); };
    el.appendChild(b);
  }
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, 4200);
}

/* ---------------- calendar export ---------------- */
const icsEsc = s => String(s).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
function fold(line) {
  const enc = new TextEncoder();
  const out = [];
  let cur = line;
  while (enc.encode(cur).length > 73) {
    let cut = cur.length;
    while (cut > 1 && enc.encode(cur.slice(0, cut)).length > 73) cut--;
    out.push(cur.slice(0, cut));
    cur = ' ' + cur.slice(cut);
  }
  out.push(cur);
  return out.join('\r\n');
}
const icsLocal = d => `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}T${pad(d.getHours())}${pad(d.getMinutes())}00`;
const icsDate = d => `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`;
const icsStamp = d => `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}Z`;
function nextWeekday(base, wd) {
  const d = new Date(base);
  const diff = (wd - d.getDay() + 7) % 7;
  d.setDate(d.getDate() + diff);
  return d;
}
function vevent(uidStr, startLines, summary, rrule, alarmMin, dur) {
  const L = ['BEGIN:VEVENT', 'UID:' + uidStr + '@nazzam', 'DTSTAMP:' + icsStamp(new Date())];
  L.push.apply(L, startLines);
  if (dur) L.push('DURATION:' + dur);
  L.push('SUMMARY:' + icsEsc(summary));
  if (rrule) L.push('RRULE:' + rrule);
  L.push('BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:' + icsEsc(summary), 'TRIGGER:-PT' + (alarmMin || 0) + 'M', 'END:VALARM', 'END:VEVENT');
  return L;
}
function buildICS() {
  const L = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Nazzam//Organizer//AR', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', 'X-WR-CALNAME:نظّام'];
  const today = new Date();
  for (const r of db.rem) {
    if (r.mode !== 'fixed' || !r.time) continue;
    const p = r.time.split(':').map(Number);
    const base = new Date(); base.setHours(p[0], p[1], 0, 0);
    const days = (r.days && r.days.length) ? r.days : [0, 1, 2, 3, 4, 5, 6];
    if (days.length === 7) {
      L.push.apply(L, vevent('rem-' + r.id, ['DTSTART:' + icsLocal(base)], r.title, 'FREQ=DAILY', 0, 'PT15M'));
    } else {
      for (const wd of days) {
        const d = nextWeekday(base, wd);
        L.push.apply(L, vevent('rem-' + r.id + '-' + wd, ['DTSTART:' + icsLocal(d)], r.title, 'FREQ=WEEKLY;BYDAY=' + BYDAY[wd], 0, 'PT15M'));
      }
    }
  }
  for (const t of db.tasks) {
    if (t.done || !t.due) continue;
    const k = dueKey(t), time = dueTime(t);
    const rrule = t.repeat && t.repeat !== 'none' ? 'FREQ=' + t.repeat.toUpperCase() : null;
    if (time) {
      const d = new Date(k + 'T' + time + ':00');
      L.push.apply(L, vevent('task-' + t.id, ['DTSTART:' + icsLocal(d)], t.title, rrule, 0, 'PT15M'));
    } else {
      const d = dateFromKey(k);
      const nx = addDays(d, 1);
      L.push.apply(L, vevent('task-' + t.id, ['DTSTART;VALUE=DATE:' + icsDate(d), 'DTEND;VALUE=DATE:' + icsDate(nx)], t.title, rrule, 9 * 60, null));
    }
  }
  L.push('END:VCALENDAR');
  return L.map(fold).join('\r\n') + '\r\n';
}
function downloadICS() {
  const ics = buildICS();
  const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'nazzam.ics';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
  toast('الملف اتنزل. افتحه من تطبيق الملفات واختار «إضافة للتقويم».');
}

/* ---------------- info sheet ---------------- */
function showInfo() {
  const standalone = window.navigator.standalone === true || window.matchMedia('(display-mode: standalone)').matches;
  const st = notifState();
  let h = '';
  if (!standalone) {
    h += `<p><strong>الأول: ضيفه على الشاشة الرئيسية.</strong></p>
    <ol class="steps"><li>افتح الصفحة في سفاري.</li><li>اضغط زرار المشاركة (المربع اللي فوق).</li><li>اختار «إضافة إلى الشاشة الرئيسية».</li><li>افتح الأيقونة الجديدة من الشاشة، وبعدها التنبيهات هتشتغل.</li></ol>`;
  }
  if (st === 'unsupported') {
    h += `<p>إنت فاتح التطبيق جوه سفاري، والتنبيهات مش متاحة غير لما يتفتح من أيقونة على الشاشة الرئيسية.</p>`;
  } else if (st === 'granted') {
    h += `<p><strong>التنبيهات مسموحة.</strong> هينبّهك طالما التطبيق مفتوح.</p>`;
  } else {
    h += `<p>دوس على زرار «اسمح بالتنبيهات» في نفس الشاشة، وبعدها وافق على طلب الآيفون.</p>`;
  }
  h += `<p><strong>بصراحة:</strong> تطبيق ويب مقفول مش يقدر ينبّه لوحده. عشان كده التطبيق بيصدّر تذكيراتك لملف تقويم، والتقويم هو اللي بيرن في معاده وإنت مش فاتح حاجة.</p>`;
  $('#infoBody').innerHTML = h;
  const btn = $('#infoOk');
  if (st === 'default') {
    btn.textContent = 'اسمح بالتنبيهات';
    btn.onclick = async () => {
      try { await Notification.requestPermission(); } catch (e) { }
      closeSheet(); render(); toast('تمام');
    };
  } else {
    btn.textContent = 'تمام';
    btn.onclick = () => closeSheet();
  }
  openSheet($('#infoSheet'));
}

/* ---------------- events ---------------- */
$('#tabbar').addEventListener('click', e => {
  const b = e.target.closest('[data-view]');
  if (!b) return;
  state.view = b.dataset.view;
  render();
  window.scrollTo({ top: 0 });
});

$('#view').addEventListener('click', e => {
  const el = e.target.closest('[data-act]');
  if (e.target.closest('[data-range]')) {
    state.moneyRange = e.target.closest('[data-range]').dataset.range;
    render();
    return;
  }
  if (!el) return;
  const act = el.dataset.act;
  const id = el.dataset.id;
  if (act === 'toggle') toggleTask(id);
  else if (act === 'edit') openTaskSheet(id);
  else if (act === 'rem-edit') openRemSheet(id);
  else if (act === 'rem-time') openTimeSheet(id);
  else if (act === 'tx-edit') openMoneySheet(id);
  else if (act === 'export') downloadICS();
});

function toggleTask(id) {
  const t = db.tasks.find(x => x.id === id);
  if (!t) return;
  if (!t.done) {
    t.done = true;
    t.doneAt = Date.now();
    const nx = nextDue(t.due, t.repeat);
    if (nx) {
      let d = nx;
      while (d && new Date(d.length > 10 ? d : d + 'T23:59') < new Date()) d = nextDue(d, t.repeat);
      const nt = { id: uid(), title: t.title, note: t.note || '', due: d, repeat: t.repeat, done: false, createdAt: Date.now() };
      db.tasks.push(nt);
      t.spawned = nt.id;
    }
    save(); render();
    toast('خلصت: ' + t.title);
  } else {
    t.done = false; t.doneAt = null;
    if (t.spawned) {
      const i = db.tasks.findIndex(x => x.id === t.spawned);
      if (i > -1) db.tasks.splice(i, 1);
      t.spawned = null;
    }
    save(); render();
  }
}

function openTimeSheet(id) {
  state.timeRemId = id;
  const r = db.rem.find(x => x.id === id);
  $('#timeSheetTitle').textContent = r ? r.title : 'وقت النهاردة';
  const cur = remTimeFor(r, todayKey()) || hm(new Date());
  $('#tsTime').value = cur;
  openSheet($('#timeSheet'));
}

$('#timeSheet').addEventListener('submit', e => {
  e.preventDefault();
  const r = db.rem.find(x => x.id === state.timeRemId);
  const v = $('#tsTime').value;
  if (!r || !v) return;
  r.todayTime = { date: todayKey(), time: v };
  save(); closeSheet(); render();
  toast('تمام، هفكّرك ' + fmtTime(v));
});

$('#scrim').addEventListener('click', closeSheet);
$$('[data-close]').forEach(b => b.addEventListener('click', closeSheet));

/* FAB */
$('#fab').addEventListener('click', () => {
  if (state.view === 'money') openMoneySheet(null);
  else if (state.view === 'rem') openRemSheet(null);
  else openTaskSheet(null);
});

/* bell */
$('#bellBtn').addEventListener('click', showInfo);

/* task sheet wiring */
$$('#tDateChips .chip').forEach(c => c.addEventListener('click', () => {
  const d = c.dataset.days;
  if (d === 'none') { $('#tDate').value = ''; $('#tTime').value = ''; }
  else { $('#tDate').value = ymd(addDays(new Date(), Number(d))); }
  syncDateChips();
}));
$('#tDate').addEventListener('change', syncDateChips);
$$('#tRepeatChips .chip').forEach(c => c.addEventListener('click', () => setRepeat(c.dataset.rep)));

$('#taskSheet').addEventListener('submit', e => {
  e.preventDefault();
  const title = $('#tTitle').value.trim();
  if (!title) return;
  const date = $('#tDate').value;
  const time = $('#tTime').value;
  const due = date ? (time ? date + 'T' + time : date) : null;
  const note = $('#tNote').value.trim();
  if (state.taskEditId) {
    const t = db.tasks.find(x => x.id === state.taskEditId);
    if (t) Object.assign(t, { title, note, due, repeat: state.tRepeat });
  } else {
    db.tasks.push({ id: uid(), title, note, due, repeat: state.tRepeat, done: false, createdAt: Date.now() });
  }
  save(); closeSheet(); render();
  toast(state.taskEditId ? 'اتعدلت' : 'اتضافت');
});

$('#tDelete').addEventListener('click', () => {
  const id = state.taskEditId;
  const i = db.tasks.findIndex(x => x.id === id);
  if (i < 0) return;
  const backup = db.tasks[i];
  db.tasks.splice(i, 1);
  save(); closeSheet(); render();
  toast('اتمسحت', 'رجّعها', () => { db.tasks.push(backup); save(); render(); });
});

/* money sheet wiring */
$$('#mKind button').forEach(b => b.addEventListener('click', () => setKind(b.dataset.kind)));
$('#mCats').addEventListener('click', e => {
  const b = e.target.closest('[data-cat]');
  if (!b) return;
  state.mCat = b.dataset.cat;
  $$('#mCats .chip').forEach(c => c.classList.toggle('is-on', c === b));
});

$('#moneySheet').addEventListener('submit', e => {
  e.preventDefault();
  const amount = parseFloat($('#mAmount').value);
  if (!amount || amount <= 0) return;
  const note = $('#mNote').value.trim();
  const date = $('#mDate').value || todayKey();
  const cat = state.mCat || CATS[state.mKind][0];
  if (state.moneyEditId) {
    const t = db.tx.find(x => x.id === state.moneyEditId);
    if (t) Object.assign(t, { kind: state.mKind, amount, note, date, cat });
  } else {
    db.tx.push({ id: uid(), kind: state.mKind, amount, note, date, cat, createdAt: Date.now() });
  }
  save(); closeSheet(); render();
  toast('اتسجلت');
});

$('#mDelete').addEventListener('click', () => {
  const id = state.moneyEditId;
  const i = db.tx.findIndex(x => x.id === id);
  if (i < 0) return;
  const backup = db.tx[i];
  db.tx.splice(i, 1);
  save(); closeSheet(); render();
  toast('اتمسحت', 'رجّعها', () => { db.tx.push(backup); save(); render(); });
});

/* reminder sheet wiring */
$$('#rMode button').forEach(b => b.addEventListener('click', () => setRemMode(b.dataset.mode)));
$$('#rDays .chip').forEach(c => c.addEventListener('click', () => {
  const d = c.dataset.day;
  if (d === 'all') { setRemDays(null); return; }
  const wd = Number(d);
  let days = state.remDays ? state.remDays.slice() : [0, 1, 2, 3, 4, 5, 6];
  if (days.indexOf(wd) > -1) days = days.filter(x => x !== wd);
  else days.push(wd);
  setRemDays(days.length === 7 ? null : (days.length ? days : null));
}));

$('#remSheet').addEventListener('submit', e => {
  e.preventDefault();
  const title = $('#rTitle').value.trim();
  if (!title) return;
  const mode = state.remMode;
  const time = mode === 'fixed' ? ($('#rTime').value || '09:00') : null;
  const days = state.remDays && state.remDays.length ? state.remDays.slice().sort() : null;
  if (state.remEditId) {
    const r = db.rem.find(x => x.id === state.remEditId);
    if (r) Object.assign(r, { title, mode, time, days });
  } else {
    db.rem.push({ id: uid(), title, mode, time, days, todayTime: null, createdAt: Date.now() });
  }
  save(); closeSheet(); render();
  toast('اتحفظ');
});

$('#rDelete').addEventListener('click', () => {
  const id = state.remEditId;
  const i = db.rem.findIndex(x => x.id === id);
  if (i < 0) return;
  const backup = db.rem[i];
  db.rem.splice(i, 1);
  save(); closeSheet(); render();
  toast('اتمسح', 'رجّعه', () => { db.rem.push(backup); save(); render(); });
});

/* keyboard escape */
document.addEventListener('keydown', e => { if (e.key === 'Escape') closeSheet(); });

/* ---------------- boot ---------------- */
render();
checkDue();
setInterval(checkDue, 20000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) { render(); checkDue(); } });

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js').catch(() => { });
  });
}
