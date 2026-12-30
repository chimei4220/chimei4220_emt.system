# PDF 壓縮頁面（給教材組系統用）

獨立網頁：選 PDF、設定目標大小（預設 300 KB）、在瀏覽器內壓縮、自己下載。
不經過 Apps Script 和 Google Sheet，檔案不會離開使用者的電腦。

## 給 Claude 的任務
1. 把整個 `pdf-compress/` 資料夾原樣放進教材組系統的 GitHub repo，跟首頁同一層。
2. 在系統選單加一個連結：
   `<a href="pdf-compress/" target="_blank" rel="noopener">PDF 壓縮</a>`
3. 需要配色一致時，只改 `index.html` 最上面 `:root` 的顏色變數。
4. 不用改 Apps Script、試算表或登入驗證。這個頁面本身不需要登入，也不含任何系統資料。

## 檔案
| 檔案 | 用途 |
|---|---|
| `index.html` | 畫面 |
| `worker.js` | 壓縮流程，`LEVELS` 是由畫質好到差的 6 種設定；`IMAGE_LEVELS` 是壓不到目標時，使用者按「轉成圖片」才用的 5 種設定 |
| `engine/gs.js`、`engine/gs.wasm` | Ghostscript 10.8.1（npm `@okathira/ghostpdl-wasm@10.8.1`，未修改），約 15 MB |
| `engine/LICENSE.txt` | AGPL-3.0 授權 |

## 不要改掉的地方
- `worker.js` 的 `-dColorConversionStrategy=/RGB`：拿掉後，有透明背景的圖片會消失（實測過）。
- `/image error/` 的檢查：避免讓人下載到缺圖的檔案。
- 頁尾的授權與原始碼連結：AGPL 要求。
- 不要把 `gs.js` 或 `worker.js` 併進教材組系統的主程式，維持獨立頁面，用連結開啟。

## 測試
- 要從網站（GitHub Pages）開，直接點兩下 `index.html` 不能用。
- 需要較新的瀏覽器：Chrome / Edge 93 以上、Firefox 114 以上、Safari 15.4 以上。
- 第一次壓縮要下載約 15 MB 的引擎，院內電腦請實測會不會被擋。

## 已知限制
- 顏色會統一成 RGB，要送印刷廠的 CMYK 檔請用原檔。
- 數位簽章會失效、可填寫表單可能無法再填（頁面會提醒）。
- 原檔沒有內嵌字型時，字體可能改變，文字可能無法搜尋（頁面會提醒）。
- 加密的 PDF 要先解除密碼。
