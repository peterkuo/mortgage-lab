# mortgage-lab 專案規則

此為獨立的 GitHub Pages Web App。開工先核對相鄰的 `../webapp-kit/AGENTS.md` 及其共用章節（離線備援見 [完整規則快照](docs/WEBAPP-RULES.md)）。用繁體中文（台灣）溝通。

- 遵循 `webapp-kit` 共用規範：兩次確認、獨立 Git 分支 `main`、專案鎖協調（`lock.mjs`）、版號 `v001` 格式、R042 署名與底部公開清單連結、R053 分享按鈕（本工具為帶參數計算與對決結果型，置於頁首主畫面）、GoatCounter 統計（僅正式站 `/mortgage-lab/`）。
- 嚴格零外部執行期依賴（Zero CDN），所有計算、SVG 圖表與 CSV 匯出都在本機瀏覽器執行，離線單檔 `offline.html` 可完整運作。
- 修改交付內容後執行 `node tools/prepare-preview.mjs`、`node --test tools/verify.mjs`；發布使用 `node tools/publish.mjs`（或從共用庫呼叫 `node tools/publish-app.mjs mortgage-lab --publish`）。

## 本專案特有需求

- **`v001 · Beta` 首發範圍**：介面支援繁體中文（台灣）與英文；`tools/directory-names.json` 已補齊 18 語系顯示名稱。轉正時再視需求擴充其他介面語系。
- **財務計算底線**：提前還款與定投 ETF 必須維持「同月總現金流出一致」的公平比較（提前還清後釋出的月付金自動轉投同一檔 ETF 複利），並在 `tools/verify.mjs` 保留零套利平價測試。
- **歷史版本封存**：`tools/history.mjs` 僅放行 R042 `footer` 中指向 `https://peterkuo.github.io/webApps/` 的被動超連結，其餘外部 `href`/`src` 與網路 API 一律拒絕。`app.js` 內儲存操作限直接呼叫 `localStorage.getItem`/`setItem`/`removeItem`（包 `try/catch`），以確保 `history.mjs` 可自動隔離舊版儲存鍵。
- **CSV 匯出**：前置 UTF-8 BOM (`\uFEFF`)，確保台灣使用者以 Microsoft Excel 直接開啟不亂碼。
