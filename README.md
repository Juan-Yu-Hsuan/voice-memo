# 🎙️ 語音備忘錄（Voice Memo PWA）

一個可以**語音輸入**、自動分類、設定截止日與重複提醒的手機備忘錄。
前端是「網頁 App（PWA）」，加到 iPhone 主畫面後跟原生 App 一樣；
後端是一台小小的**推播伺服器**，讓你沒打開 App 也能在背景收到提醒。

> 事項內容存在你手機本機（localStorage）。只有「提醒排程」會送到**你自己架的**伺服器。

---

## 功能

- 🎤 **語音輸入** — 點麥克風說一句，自動變成一筆待辦
- 🏷️ **自動分類** — 講「開會」歸工作、「買牙膏」歸購物、「回診」歸健康…（可手動改）
- 📅 **語音設截止日** — 說「明天下午三點開會」「禮拜五晚上八點繳房租」會自動抓出提醒時間
- 🔁 **重複提醒** — 每天 / 每週 / 每月
- ⭐ **標記重要** + 篩選（待辦／重要／全部／已完成 ＋ 分類）
- 🔔 **背景推播** — 到時間就算沒打開 App 也跳通知（需搭配伺服器，iOS 16.4+）
- 📴 離線可用、🔒 純本機儲存事項

---

## 整體架構

```
┌─────────────┐   每次事項變動同步排程   ┌──────────────────┐
│  手機 PWA    │ ───────────────────────▶ │  推播伺服器       │
│ (前端靜態檔) │                          │ (Node + web-push) │
│  localStorage│ ◀─────────────────────── │  每分鐘檢查時間    │
└─────────────┘     到點發 Web Push        └──────────────────┘
```

- **前端**：放任何靜態空間（GitHub Pages / Netlify / Vercel）
- **後端**：放任何能跑 Node 的地方（Render / Railway / 你自己的 VPS）
- 兩邊都要 **HTTPS**（推播與通知的硬性要求）

---

## 第一部分：把前端裝到 iPhone

### 1. 上線（擇一）

- **Netlify（最快）**：把 `voice-memo-pwa/` 整個資料夾拖到 [netlify.com/drop ↗](https://app.netlify.com/drop)，幾秒給你 https 網址。
- **GitHub Pages**：repo → Settings → Pages → 選分支 → 得到 `https://你的帳號.github.io/...`。

### 2. 加到主畫面

iPhone 用 **Safari** 開網址 → 分享 → **加入主畫面**。主畫面出現麥克風圖示即完成。

---

## 第二部分：架推播伺服器（背景提醒）

### 1. 本機先跑起來

```bash
cd voice-memo-pwa/server
npm install
cp .env.example .env
npm run keys          # 產生 VAPID 金鑰
# 把印出來的 VAPID_PUBLIC / VAPID_PRIVATE 貼進 .env
npm run dev           # 用 .env 啟動（http://localhost:4000）
```

### 2. 部署到雲端（以 Render 為例）

1. 把 repo 推到 GitHub
2. Render → New → Web Service → 選這個 repo，Root Directory 設 `voice-memo-pwa/server`
3. Build：`npm install`　Start：`npm start`
4. Environment 加上 `VAPID_PUBLIC`、`VAPID_PRIVATE`、`VAPID_SUBJECT`（你的 email）
5. 部署完會得到一個 https 網址，例如 `https://voice-memo.onrender.com`

### 3. 在 App 裡連線

iPhone 打開 PWA → ⚙️ 設定 →
1. 先按「**開啟通知提醒**」允許通知
2. 在「背景推播伺服器網址」貼上你的伺服器網址
3. 按「**連線並開啟背景推播**」→ 顯示「連線成功」就完成

之後 App 會自動把「每日重要事項彙整」「每筆事項的截止/重複時間」同步給伺服器，到點就推播。

> [!IMPORTANT]
> iOS 限制：背景推播只在「**已加到主畫面**的 PWA」+ iOS 16.4 以上才有效。一般 Safari 分頁收不到。

---

## API（伺服器）

| 方法 | 路徑 | 用途 |
|------|------|------|
| GET  | `/health` | 健康檢查 |
| GET  | `/vapidPublicKey` | 給前端訂閱用的公鑰 |
| POST | `/sync` | 上傳訂閱 + 提醒排程（前端自動呼叫） |
| POST | `/unsubscribe` | 退訂 |

---

## 語音指令範例

| 你說 | App 會 |
|------|--------|
| 「明天下午三點開會」 | 💼工作｜⏰ 明天 15:00 |
| 「後天早上九點半回診」 | 🏃健康｜⏰ 後天 09:30 |
| 「禮拜五晚上八點繳房租」 | 💰財務｜⏰ 週五 20:00 |
| 「買牙膏」 | 🛒購物（沒講時間就不設提醒，可手動加） |

時間講法支援：今天/明天/後天/大後天、星期X/禮拜X/下星期X、早上/下午/晚上 X點、X點半。

---

## 檔案結構

```
voice-memo-pwa/
├── index.html / styles.css / app.js   前端主程式
├── manifest.webmanifest / sw.js       PWA 設定與 Service Worker
├── gen-icons.mjs / icons/             App 圖示
└── server/
    ├── server.js          推播伺服器
    ├── package.json
    └── .env.example       VAPID 金鑰範本（複製成 .env）
```

---

## 隱私

- 事項文字預設只存在手機。
- 只有當你**自己設定伺服器**後，「重要事項標題」與「提醒時間」才會送到**你自己的伺服器**，用來組推播內容。不想送內容的話，可以把伺服器端 `dailySummary.titles` 忽略、只發通用提醒。
- 沒有第三方追蹤、沒有帳號系統。
