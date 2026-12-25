# mortgage-lab 接手紀錄

## 目標與使用情境
- 零廣告、無房仲留資彈窗的專業房貸精算工具（`v001 · Beta` 試作首發）。
- 支援本息平均攤還／本金平均攤還、寬限期（0–5 年）前後月付暴增衝擊與升息壓力測試、提前還款（縮短年期）vs 投入 ETF 同預算公平淨資產對決圖、逐年／逐月明細表匯出 CSV（UTF-8 BOM）。
- 裝置分類：一般全裝置工具（桌面雙欄工作台、手機 390×844 單欄垂直流，表格內捲動零水平溢位）。
- 分享按鈕歸類（R053）：帶參數設定／對決結果型 → 置於頁首主畫面。

## 施工前查核與適用條件
- 查核日期：2026-12-25。依 `webapp-kit` 最新 `AGENTS.md`、`design.md`、`languages.md`、`legal.md`、`publishing.md` 建立。
- 當次授權：使用者明確全權授權一條龍實作、自動化驗收、本機 Git 提交、建立/推送 `peterkuo/mortgage-lab` 公開儲存庫、啟用 GitHub Pages、同步 Local 與公開清單 `webApps`，並標記 `v001 · Beta`。
- 適用例外／Beta 暫緩：介面語系先提供繁體中文（台灣）與英文（`tools/directory-names.json` 已補齊 18 語系）；轉正前再視需求補齊其餘 16 種介面語系與全平台實機細磨。

## 檔案分工、資料保存、版本與快取機制
- `calc.js`：純財務運算核心（無 DOM／網路依賴），支援零套利公平對決、升息壓力測試與 CSV BOM 產出。
- `app.js`：UI 狀態、深連結 `#` 參數解析、原生向量 SVG 雙曲線／餘額／本息堆疊圖、`localStorage`（`mortgage-lab.state` 含 `schemaVersion: 1`、`mortgage-lab.language`，均包 `try/catch`）。
- `locales.js`：中英完整字串；`tools/directory-names.json`：18 語系公開清單顯示名稱。
- `version.js`：`const RELEASE = 'v001';`；頁首顯示 `v001 · Beta` ＋純文字不可點擊 `by TaiOne`（R042）。
- `sw.js`：瀏覽器自動查版與主畫面獨立手動更新快取隔離（含 `calc.js`）。
- `tools/history.mjs`：首版 `history/index.json` 為 `[]`；已調整放行 R042 `footer` 被動目錄連結 `https://peterkuo.github.io/webApps/`。

## 單檔離線版產生與驗收、授權和素材來源
- `offline.html` 由 `node tools/offline.mjs`／`node tools/prepare-preview.mjs` 產生，內嵌 `style.css`、`version.js`、`locales.js`、`calc.js`、`app.js` 與完整 MIT `LICENSE`。
- 圖示（`icons/app-180.png`、`192`、`512`）由 `tools/icons.mjs` 原創繪製，零第三方圖片／字型／CDN。

## 正式站瀏覽統計
- 使用 `taione` 的 GoatCounter（`https://taione.goatcounter.com/count`），僅正式站 `/mortgage-lab/` 與 `/mortgage-lab/index.html` 可見頂層頁面統計一次，排除本機、離線、下載檔與網址 `#` 參數。

## GitHub 儲存庫、分支、Pages 來源、正式網址
- 儲存庫：`https://github.com/peterkuo/mortgage-lab`（public，`main` 根目錄 GitHub Pages）
- 正式網址：`https://peterkuo.github.io/mortgage-lab/`

## 預覽、測試與發布指令
```sh
node tools/prepare-preview.mjs
node --test tools/verify.mjs
node tools/preview.mjs
node tools/publish.mjs
```

## 已測項目與結果、待實機項目
- `node tools/prepare-preview.mjs`：`Preview v001`（`offline.html` 同步重建完成）。
- `node --test tools/verify.mjs`：12/12 PASS（無重複 `id`、中英雙語與回退、離線單檔完整 MIT 與僅放行 R042 目錄連結、`calc.js` 零套利平價／0% 利率／寬限期暴增／本金均攤／CSV BOM、`sw.js` 與 `preview.mjs` 放行清單、18 語系 `directory-names.json`、GoatCounter 隱私隔離、歷史版本封存安全檢查）。
- 無頭 Edge（CDP）端到端驗收：桌面 `1280×800` 與手機 `390×844` 均 0 `console.error` / 0 `pageerror` / 0 HTTP ≥ 400 / 0 水平溢位；實測語言選單寬度（桌機 `118px` / 手機 `243px`）、觸控目標 `>= 44px`、情境預設、本金均攤、三圖表分頁切換、逐年/逐月明細、CSV 匯出、`?` 說明頁與 R042 連結、`#` 深連結不覆寫已存偏好、使用者直接修改可跨重整保存、`offline.html` 以 `file://` 開啟零錯誤。
- 已知取捨：本機 `gh` OAuth 憑證未含 `workflow` 權限，已移除範本 `.github/workflows/verify.yml` 以完成推送，改由本機發布前執行 `node --test tools/verify.mjs` 與無頭 Edge 驗收。
- 實機待測：iPhone/iPad Safari 加入主畫面、頂端安全區清晰度、Android Chrome 安裝與觸控滑動圖表體驗。

## 已知限制與下一步
- ETF 報酬率採假設之淨年化報酬率（忽略波動與順序風險），不構成投資建議。
- 後續可依使用者試玩回饋微調：例如銀行違約金試算、兩段式／階梯式利率（前低後高）、通膨折現（實質購買力視角）、或補齊其餘 16 語系轉正。
