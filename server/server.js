/* 語音備忘錄 — 背景推播伺服器
 *
 * 做什麼：
 *  1. 保管手機端的推播訂閱（Web Push subscription）
 *  2. 每分鐘檢查一次，到了「每日提醒時間」或「某筆事項的截止/重複時間」就發推播
 *  3. iOS 16.4+ 的 PWA 加到主畫面後，即使沒打開 App 也能收到
 *
 * 儲存：用一個 data.json 檔（簡單，不需要資料庫）
 * 安全：VAPID 金鑰放 .env，data.json 不要進版控
 */
import express from 'express';
import cors from 'cors';
import webpush from 'web-push';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_FILE = path.join(__dirname, 'data.json');
const PORT = process.env.PORT || 4000;

const VAPID_PUBLIC = process.env.VAPID_PUBLIC;
const VAPID_PRIVATE = process.env.VAPID_PRIVATE;
const VAPID_SUBJECT = process.env.VAPID_SUBJECT || 'mailto:you@example.com';

if (!VAPID_PUBLIC || !VAPID_PRIVATE) {
  console.error('❌ 缺少 VAPID 金鑰。請先跑 `npm run keys` 產生，填到 .env 再啟動。');
  process.exit(1);
}
webpush.setVapidDetails(VAPID_SUBJECT, VAPID_PUBLIC, VAPID_PRIVATE);

/* ---------- 儲存 ---------- */
function loadData() {
  try { return JSON.parse(fs.readFileSync(DATA_FILE, 'utf8')); }
  catch { return { subs: {} }; }
}
function saveData(d) { fs.writeFileSync(DATA_FILE, JSON.stringify(d, null, 2)); }
let db = loadData();

/* ---------- App ---------- */
const app = express();
app.use(cors());
app.use(express.json({ limit: '256kb' }));

app.get('/health', (_, res) => res.json({ ok: true, subs: Object.keys(db.subs).length }));
app.get('/vapidPublicKey', (_, res) => res.type('text/plain').send(VAPID_PUBLIC));

// 手機端把「訂閱 + 提醒排程」同步上來（每次事項變動都會呼叫）
app.post('/sync', (req, res) => {
  const { subscription, tz, dailySummary, reminders } = req.body || {};
  if (!subscription || !subscription.endpoint) return res.status(400).json({ error: 'no subscription' });
  const key = subscription.endpoint;
  const prev = db.subs[key] || {};
  db.subs[key] = {
    subscription,
    tz: tz || 'Asia/Taipei',
    dailySummary: dailySummary || { enabled: false, time: '09:00', titles: [] },
    reminders: (reminders || []).map(r => ({
      id: r.id, title: r.title, fireAt: r.fireAt, repeat: r.repeat || 'none',
      sent: false, // 重新同步就重置，依新的 fireAt 判斷
    })),
    _lastDaily: prev._lastDaily || '',
  };
  saveData(db);
  res.json({ ok: true });
});

app.post('/unsubscribe', (req, res) => {
  const ep = req.body?.endpoint || req.body?.subscription?.endpoint;
  if (ep && db.subs[ep]) { delete db.subs[ep]; saveData(db); }
  res.json({ ok: true });
});

app.listen(PORT, () => console.log(`✅ 推播伺服器啟動：http://localhost:${PORT}`));

/* ---------- 推播 ---------- */
async function send(sub, payload) {
  try {
    await webpush.sendNotification(sub.subscription, JSON.stringify(payload));
    return true;
  } catch (e) {
    // 訂閱失效（使用者移除 App / 退訂）→ 清掉
    if (e.statusCode === 404 || e.statusCode === 410) {
      delete db.subs[sub.subscription.endpoint];
      saveData(db);
    } else {
      console.error('推播失敗', e.statusCode || e.message);
    }
    return false;
  }
}

/* ---------- 時區小工具 ---------- */
function localParts(tz) {
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hour12: false,
  });
  const p = Object.fromEntries(fmt.formatToParts(new Date()).map(x => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, hm: `${p.hour}:${p.minute}` };
}

function advance(fireAt, repeat) {
  const d = new Date(fireAt);
  if (repeat === 'daily') d.setDate(d.getDate() + 1);
  else if (repeat === 'weekly') d.setDate(d.getDate() + 7);
  else if (repeat === 'monthly') d.setMonth(d.getMonth() + 1);
  else return null;
  return d.getTime();
}

/* ---------- 每分鐘排程檢查 ---------- */
function tick() {
  const now = Date.now();
  let changed = false;

  for (const key of Object.keys(db.subs)) {
    const s = db.subs[key];
    const { date, hm } = localParts(s.tz);

    // 1) 每日重要事項彙整
    const ds = s.dailySummary;
    if (ds?.enabled && ds.time === hm && s._lastDaily !== date) {
      const titles = (ds.titles || []).slice(0, 6);
      send(s, {
        title: '🔔 今日重要事項',
        body: titles.length ? titles.map(t => '• ' + t).join('\n') : '打開看看今天要處理的事',
      });
      s._lastDaily = date;
      changed = true;
    }

    // 2) 單筆事項的截止 / 重複提醒
    for (const r of s.reminders) {
      if (!r.sent && r.fireAt && now >= r.fireAt) {
        send(s, { title: '⏰ 提醒', body: r.title });
        const next = advance(r.fireAt, r.repeat);
        if (next) { r.fireAt = next; r.sent = false; }
        else r.sent = true;
        changed = true;
      }
    }
  }
  if (changed) saveData(db);
}

setInterval(tick, 60 * 1000);
tick();
