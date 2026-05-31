/* 語音備忘錄 — 前端邏輯
 * 事項資料存在本機 localStorage；只有「推播排程」會同步到你自己的伺服器。
 */

const STORE_KEY = 'vm_tasks';
const SET_KEY = 'vm_settings';

let tasks = load(STORE_KEY, []);
let settings = load(SET_KEY, { dailyTime: '09:00', lastNotified: '', serverUrl: '' });
let currentFilter = 'todo';
let currentCat = 'all';
let editingId = null;

const CATEGORIES = {
  work:     { label: '工作', emoji: '💼', kw: ['開會','會議','報告','簡報','提案','客戶','專案','郵件','email','信','主管','同事','上班','加班','面試','合約','deadline','交件'] },
  shopping: { label: '購物', emoji: '🛒', kw: ['買','採購','訂購','下單','超市','賣場','菜','牙膏','衛生紙','日用品','補貨','逛街'] },
  health:   { label: '健康', emoji: '🏃', kw: ['運動','健身','跑步','重訓','瑜珈','看醫生','醫生','牙醫','回診','吃藥','藥','健檢','喝水','睡覺','早睡','體重'] },
  finance:  { label: '財務', emoji: '💰', kw: ['繳費','帳單','房租','水電費','匯款','轉帳','繳稅','報稅','保險','信用卡','貸款','付款','發票'] },
  life:     { label: '生活', emoji: '🏠', kw: ['打掃','洗衣','曬衣','煮飯','倒垃圾','垃圾','接小孩','送小孩','繳','修','水電','寵物','澆花','家裡'] },
  other:    { label: '其他', emoji: '📌', kw: [] },
};

/* ---------- 工具 ---------- */
function load(key, fb) { try { return JSON.parse(localStorage.getItem(key)) ?? fb; } catch { return fb; } }
function save() {
  localStorage.setItem(STORE_KEY, JSON.stringify(tasks));
  localStorage.setItem(SET_KEY, JSON.stringify(settings));
}
function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }
function todayStr() { return new Date().toLocaleDateString('sv'); }
function escapeHtml(s) { return s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

/* ---------- 自動分類 ---------- */
function classify(text) {
  for (const key of Object.keys(CATEGORIES)) {
    if (CATEGORIES[key].kw.some(w => text.includes(w))) return key;
  }
  return 'other';
}

/* ---------- 中文時間解析（語音/文字 → 截止時間） ---------- */
const ZH = { 零: 0, 一: 1, 二: 2, 兩: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10 };
function zhToNum(s) {
  if (s == null) return null;
  if (/^\d+$/.test(s)) return parseInt(s, 10);
  if (s in ZH) return ZH[s];
  if (s.includes('十')) {
    const [a, b] = s.split('十');
    return (a ? (ZH[a] || 0) : 1) * 10 + (b ? (ZH[b] || 0) : 0);
  }
  return null;
}
function addDays(d, n) { const r = new Date(d); r.setDate(r.getDate() + n); return r; }
function zhWeekday(c) { const m = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 日: 7, 天: 7 }; return m[c] || (c === '7' ? 7 : parseInt(c, 10)); }

function parseWhen(text) {
  const now = new Date();
  let date = null, hasDate = false, hasTime = false, hour = null, minute = 0;

  const rel = { 今天: 0, 今日: 0, 明天: 1, 明日: 1, 後天: 2, 大後天: 3 };
  for (const k in rel) if (text.includes(k)) { date = addDays(now, rel[k]); hasDate = true; break; }

  if (!hasDate) {
    const m = text.match(/(下*)(?:星期|禮拜|週|周)([一二三四五六日天1-7])/);
    if (m) {
      const cur = now.getDay() === 0 ? 7 : now.getDay();
      const wd = zhWeekday(m[2]);
      let diff = (wd - cur + 7) % 7; if (diff === 0) diff = 7;
      if (m[1].length) diff += 7;
      date = addDays(now, diff); hasDate = true;
    }
  }

  const tm = text.match(/(上午|早上|凌晨|中午|下午|晚上|傍晚|半夜)?\s*(\d{1,2}|[零一二兩三四五六七八九十]+)\s*(?:點|:|：)\s*(半|\d{1,2}|[零一二兩三四五六七八九十]+)?\s*分?/);
  if (tm) {
    let h = zhToNum(tm[2]); const p = tm[1] || '';
    if (/下午|晚上|傍晚/.test(p) && h < 12) h += 12;
    else if (/中午/.test(p)) h = 12;
    else if (/凌晨|半夜/.test(p) && h === 12) h = 0;
    if (tm[3] === '半') minute = 30; else if (tm[3]) minute = zhToNum(tm[3]) || 0;
    if (h != null && h >= 0 && h <= 23) { hour = h; hasTime = true; }
  }

  if (!hasDate && !hasTime) return null;
  const t = date ? new Date(date) : new Date(now);
  if (hasTime) t.setHours(hour, minute, 0, 0); else t.setHours(9, 0, 0, 0);
  if (!hasDate && hasTime && t.getTime() <= now.getTime()) t.setDate(t.getDate() + 1);
  return t.getTime();
}

function toLocalInput(epoch) {
  const d = new Date(epoch - new Date().getTimezoneOffset() * 60000);
  return d.toISOString().slice(0, 16);
}
function relativeDue(epoch) {
  const d = new Date(epoch), now = new Date();
  const day0 = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate());
  const diff = Math.round((day0(d) - day0(now)) / 86400000);
  const hm = d.toLocaleTimeString('zh-TW', { hour: '2-digit', minute: '2-digit', hour12: false });
  let day = diff === 0 ? '今天' : diff === 1 ? '明天' : diff === 2 ? '後天' : diff === -1 ? '昨天'
    : `${d.getMonth() + 1}/${d.getDate()}`;
  return `${day} ${hm}`;
}

/* ---------- DOM ---------- */
const $ = (s) => document.querySelector(s);
const listEl = $('#list'), emptyHint = $('#emptyHint'), liveText = $('#liveText');
const micBtn = $('#micBtn'), micLabel = $('#micLabel'), banner = $('#dailyBanner');
const catNew = $('#catNew'), dueNew = $('#dueNew'), repNew = $('#repNew'), impNew = $('#impNew');
const parseHint = $('#parseHint');

// 把分類選項填進兩個 select
function fillCatOptions(sel, includeAuto) {
  sel.innerHTML = includeAuto ? '<option value="auto">🏷️ 自動分類</option>' : '';
  for (const k of Object.keys(CATEGORIES)) {
    const o = document.createElement('option');
    o.value = k; o.textContent = CATEGORIES[k].emoji + ' ' + CATEGORIES[k].label;
    sel.append(o);
  }
}
fillCatOptions(catNew, true);
fillCatOptions($('#editCat'), false);

/* ---------- 新增事項 ---------- */
function createTask({ text, category, important, due, repeat }) {
  text = (text || '').trim(); if (!text) return;
  tasks.unshift({ id: uid(), text, category: category || classify(text), important: !!important, done: false, createdAt: Date.now(), due: due || null, repeat: repeat || 'none' });
  save(); render(); scheduleSync();
}

function addFromInputs() {
  const text = $('#textInput').value.trim(); if (!text) return;
  let due = dueNew.value ? new Date(dueNew.value).getTime() : parseWhen(text);
  createTask({
    text,
    category: catNew.value === 'auto' ? classify(text) : catNew.value,
    important: impNew.checked,
    due,
    repeat: repNew.value,
  });
  $('#textInput').value = ''; dueNew.value = ''; repNew.value = 'none'; impNew.checked = false; catNew.value = 'auto'; parseHint.textContent = '';
}
$('#addBtn').addEventListener('click', addFromInputs);
$('#textInput').addEventListener('keydown', (e) => { if (e.key === 'Enter') addFromInputs(); });
$('#textInput').addEventListener('input', (e) => {
  const due = parseWhen(e.target.value);
  parseHint.textContent = due ? '📅 偵測到時間：' + relativeDue(due) + '（可在右邊微調）' : '';
  if (due && !dueNew.value) dueNew.value = toLocalInput(due);
});

/* ---------- 語音輸入 ---------- */
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
let recognition = null, recording = false;
if (SR) {
  recognition = new SR();
  recognition.lang = 'zh-TW'; recognition.interimResults = true; recognition.continuous = false;
  let finalText = '';
  recognition.onresult = (e) => {
    let interim = ''; finalText = '';
    for (let i = 0; i < e.results.length; i++) {
      const t = e.results[i][0].transcript;
      if (e.results[i].isFinal) finalText += t; else interim += t;
    }
    liveText.textContent = (finalText + interim) || '聽你說…';
  };
  recognition.onerror = (e) => {
    stopRec();
    if (e.error === 'not-allowed' || e.error === 'service-not-allowed') liveText.textContent = '⚠️ 麥克風權限被擋住了，請允許，或用下方鍵盤的麥克風口述。';
    else if (e.error === 'no-speech') liveText.textContent = '沒聽到聲音，再試一次～';
  };
  recognition.onend = () => {
    const t = finalText.trim();
    if (t) {
      const due = parseWhen(t), cat = classify(t);
      createTask({ text: t, category: cat, important: false, due, repeat: 'none' });
      liveText.textContent = `✅ 已加入「${CATEGORIES[cat].emoji}${CATEGORIES[cat].label}」` + (due ? `，提醒：${relativeDue(due)}` : '') + '：' + t;
    }
    finalText = ''; stopRec();
  };
} else {
  micLabel.textContent = '此瀏覽器不支援語音，請用下方鍵盤口述';
}
function startRec() { if (!recognition || recording) return; try { recognition.start(); recording = true; micBtn.classList.add('recording'); micLabel.textContent = '聽你說…（再點一下結束）'; liveText.textContent = ''; } catch {} }
function stopRec() { recording = false; micBtn.classList.remove('recording'); micLabel.textContent = '點一下開始說話'; try { recognition && recognition.stop(); } catch {} }
micBtn.addEventListener('click', () => { if (!SR) { $('#textInput').focus(); return; } recording ? stopRec() : startRec(); });

/* ---------- 渲染 ---------- */
function visibleTasks() {
  let arr = tasks;
  if (currentFilter === 'todo') arr = arr.filter(t => !t.done);
  else if (currentFilter === 'important') arr = arr.filter(t => t.important && !t.done);
  else if (currentFilter === 'done') arr = arr.filter(t => t.done);
  if (currentCat !== 'all') arr = arr.filter(t => (t.category || 'other') === currentCat);
  return arr;
}

function buildCatFilters() {
  const used = [...new Set(tasks.map(t => t.category || 'other'))];
  const wrap = $('#catFilters');
  wrap.innerHTML = '';
  if (!used.length) return;
  const mk = (val, label) => {
    const b = document.createElement('button');
    b.className = 'cat-chip' + (currentCat === val ? ' active' : '');
    b.textContent = label;
    b.onclick = () => { currentCat = val; render(); };
    return b;
  };
  wrap.append(mk('all', '全部分類'));
  for (const k of Object.keys(CATEGORIES)) if (used.includes(k)) wrap.append(mk(k, CATEGORIES[k].emoji + ' ' + CATEGORIES[k].label));
}

function render() {
  buildCatFilters();
  const items = visibleTasks();
  listEl.innerHTML = '';
  emptyHint.classList.toggle('hidden', items.length > 0);

  const repLabel = { daily: '🔁每天', weekly: '🔁每週', monthly: '🔁每月' };
  for (const t of items) {
    const li = document.createElement('li');
    li.className = 'item' + (t.done ? ' done' : '') + (t.important ? ' important' : '');

    const check = document.createElement('button');
    check.className = 'check'; check.setAttribute('aria-label', '完成');
    check.onclick = () => { t.done = !t.done; save(); render(); scheduleSync(); };

    const body = document.createElement('div');
    body.className = 'item-body';
    const text = document.createElement('div');
    text.className = 'item-text'; text.textContent = t.text;
    text.onclick = () => openEdit(t.id);

    const tags = document.createElement('div');
    tags.className = 'tags';
    const c = CATEGORIES[t.category] || CATEGORIES.other;
    const ct = document.createElement('span'); ct.className = 'tag'; ct.textContent = c.emoji + ' ' + c.label; tags.append(ct);
    if (t.due) {
      const dt = document.createElement('span');
      const over = !t.done && t.due < Date.now();
      dt.className = 'tag due' + (over ? ' overdue' : '');
      dt.textContent = (over ? '⚠️ ' : '⏰ ') + relativeDue(t.due);
      tags.append(dt);
    }
    if (t.repeat && t.repeat !== 'none') { const rt = document.createElement('span'); rt.className = 'tag repeat'; rt.textContent = repLabel[t.repeat]; tags.append(rt); }

    body.append(text, tags);

    const actions = document.createElement('div');
    actions.className = 'item-actions';
    const star = document.createElement('button');
    star.className = 'star' + (t.important ? ' on' : ''); star.textContent = '⭐'; star.title = '重要';
    star.onclick = () => { t.important = !t.important; save(); render(); scheduleSync(); };
    const edit = document.createElement('button');
    edit.textContent = '✏️'; edit.title = '編輯'; edit.onclick = () => openEdit(t.id);
    actions.append(star, edit);

    li.append(check, body, actions);
    listEl.append(li);
  }
}

document.querySelectorAll('#stateFilters .filter').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('#stateFilters .filter').forEach(b => b.classList.remove('active'));
    btn.classList.add('active'); currentFilter = btn.dataset.filter; render();
  });
});

/* ---------- 編輯事項 ---------- */
const editPanel = $('#editPanel');
function openEdit(id) {
  const t = tasks.find(x => x.id === id); if (!t) return;
  editingId = id;
  $('#editText').value = t.text;
  $('#editCat').value = t.category || 'other';
  $('#editDue').value = t.due ? toLocalInput(t.due) : '';
  $('#editRep').value = t.repeat || 'none';
  $('#editImp').checked = !!t.important;
  editPanel.classList.remove('hidden');
}
$('#closeEdit').onclick = () => editPanel.classList.add('hidden');
editPanel.addEventListener('click', e => { if (e.target === editPanel) editPanel.classList.add('hidden'); });
$('#saveEdit').onclick = () => {
  const t = tasks.find(x => x.id === editingId); if (!t) return;
  t.text = $('#editText').value.trim() || t.text;
  t.category = $('#editCat').value;
  t.due = $('#editDue').value ? new Date($('#editDue').value).getTime() : null;
  t.repeat = $('#editRep').value;
  t.important = $('#editImp').checked;
  save(); render(); scheduleSync(); editPanel.classList.add('hidden');
};
$('#deleteEdit').onclick = () => {
  tasks = tasks.filter(x => x.id !== editingId); save(); render(); scheduleSync(); editPanel.classList.add('hidden');
};

/* ---------- 設定 ---------- */
const panel = $('#settingsPanel');
$('#settingsBtn').onclick = () => {
  $('#dailyTime').value = settings.dailyTime;
  $('#serverUrl').value = settings.serverUrl || '';
  panel.classList.remove('hidden'); refreshNotifyStatus(); refreshServerStatus();
};
$('#closeSettings').onclick = () => panel.classList.add('hidden');
panel.addEventListener('click', e => { if (e.target === panel) panel.classList.add('hidden'); });
$('#dailyTime').addEventListener('change', e => { settings.dailyTime = e.target.value; save(); scheduleSync(); });
$('#clearDone').onclick = () => { if (!confirm('確定清掉所有已完成的項目？')) return; tasks = tasks.filter(t => !t.done); save(); render(); scheduleSync(); };

/* ---------- 通知（前景） ---------- */
function refreshNotifyStatus() {
  const s = $('#notifyStatus');
  if (!('Notification' in window)) { s.textContent = '此裝置不支援網頁通知。'; return; }
  s.textContent = { granted: '✅ 通知已開啟', denied: '❌ 通知被拒絕，請到系統設定開啟', default: '尚未開啟通知' }[Notification.permission] || '';
}
$('#enableNotify').onclick = async () => {
  if (!('Notification' in window)) { alert('此裝置不支援網頁通知，但打開 App 時仍會用橫幅提醒你。'); return; }
  const p = await Notification.requestPermission(); refreshNotifyStatus();
  if (p === 'granted') notify('通知已開啟 🎉', '之後每天 ' + settings.dailyTime + ' 會提醒你重要事項');
};
$('#testNotify').onclick = () => {
  const imp = tasks.filter(t => t.important && !t.done);
  notify('今日重要事項（測試）', imp.length ? imp.map(t => '• ' + t.text).join('\n') : '目前沒有標記為重要的待辦');
};
function notify(title, body) {
  if (!('Notification' in window) || Notification.permission !== 'granted') return;
  try {
    if (navigator.serviceWorker?.ready) navigator.serviceWorker.ready.then(r => r.showNotification(title, { body, icon: 'icons/icon-192.png', badge: 'icons/icon-192.png', tag: 'vm' }));
    else new Notification(title, { body, icon: 'icons/icon-192.png' });
  } catch {}
}

/* ---------- 背景推播：訂閱 + 同步排程 ---------- */
function urlB64ToUint8(base64) {
  const pad = '='.repeat((4 - base64.length % 4) % 4);
  const b64 = (base64 + pad).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(b64); return Uint8Array.from([...raw].map(c => c.charCodeAt(0)));
}
function refreshServerStatus() {
  const el = $('#serverStatus');
  if (!settings.serverUrl) { el.textContent = '尚未設定伺服器（目前只有前景提醒）。'; return; }
  navigator.serviceWorker?.ready.then(r => r.pushManager.getSubscription()).then(sub => {
    el.textContent = sub ? '✅ 背景推播已連線：' + settings.serverUrl : '已填網址，但尚未訂閱，請點上面按鈕連線。';
  }).catch(() => {});
}
$('#connectServer').onclick = async () => {
  const el = $('#serverStatus');
  const url = $('#serverUrl').value.trim().replace(/\/$/, '');
  if (!url) { el.textContent = '請先填伺服器網址。'; return; }
  settings.serverUrl = url; save();
  try {
    if (Notification.permission !== 'granted') { const p = await Notification.requestPermission(); if (p !== 'granted') { el.textContent = '需要允許通知才能背景推播。'; return; } }
    const reg = await navigator.serviceWorker.ready;
    const key = await (await fetch(url + '/vapidPublicKey')).text();
    let sub = await reg.pushManager.getSubscription();
    if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlB64ToUint8(key.trim()) });
    await syncToServer(sub);
    el.textContent = '✅ 連線成功，背景推播已開啟！';
    refreshNotifyStatus();
  } catch (e) {
    el.textContent = '❌ 連線失敗：' + (e.message || e) + '（確認網址、HTTPS、伺服器有開）';
  }
};

let syncTimer = null;
function scheduleSync() { clearTimeout(syncTimer); syncTimer = setTimeout(() => syncToServer(), 1200); }
async function syncToServer(forcedSub) {
  if (!settings.serverUrl || !('serviceWorker' in navigator)) return;
  try {
    const reg = await navigator.serviceWorker.ready;
    const sub = forcedSub || await reg.pushManager.getSubscription();
    if (!sub) return;
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Taipei';
    const payload = {
      subscription: sub,
      tz,
      dailySummary: {
        enabled: ('Notification' in window) && Notification.permission === 'granted',
        time: settings.dailyTime,
        titles: tasks.filter(t => t.important && !t.done).map(t => t.text),
      },
      reminders: tasks.filter(t => t.due && !t.done).map(t => ({ id: t.id, title: t.text, fireAt: t.due, repeat: t.repeat || 'none' })),
    };
    await fetch(settings.serverUrl + '/sync', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
  } catch {}
}

/* ---------- 每日提醒（前景） ---------- */
function dueToday() {
  const [h, m] = settings.dailyTime.split(':').map(Number);
  const now = new Date();
  return now.getHours() > h || (now.getHours() === h && now.getMinutes() >= m);
}
function showDailyBanner() {
  const imp = tasks.filter(t => t.important && !t.done);
  if (!imp.length) { banner.classList.add('hidden'); return; }
  banner.classList.remove('hidden');
  banner.innerHTML = '🔔 今天有 <b>' + imp.length + '</b> 件重要事項：<ul>' + imp.slice(0, 6).map(t => '<li>' + escapeHtml(t.text) + '</li>').join('') + '</ul>';
}
function checkDailyReminder() {
  showDailyBanner();
  const today = todayStr();
  if (dueToday() && settings.lastNotified !== today) {
    const imp = tasks.filter(t => t.important && !t.done);
    if (imp.length) { notify('🔔 今日重要事項 ' + settings.dailyTime, imp.map(t => '• ' + t.text).join('\n')); settings.lastNotified = today; save(); }
  }
}
setInterval(checkDailyReminder, 30000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) checkDailyReminder(); });

/* ---------- Service Worker ---------- */
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});

/* ---------- 啟動 ---------- */
render();
checkDailyReminder();
scheduleSync();
