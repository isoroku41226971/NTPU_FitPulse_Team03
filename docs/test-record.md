# Test Record — NTPU FitPulse

每個測試案例記錄：測試 ID、對應 Story key、步驟/輸入、預期結果、實際結果、Pass/Fail、測試者（不是作者）、證據。
測試案例在對應 Story 的 PR 中新增；結果由實際執行的人填寫，不預先填入。

| Test ID | Story | Steps / input | Expected | Actual | Pass/Fail | Tester | Evidence |
| --- | --- | --- | --- | --- | --- | --- | --- |
| S3-01 | S3 / FP-19 | 1. 用 `staff01` / `staff-demo` 登入，打開 `/staff`<br>2. 學生選「示範學生 01」、場地選「重訓室」，按 Check-in<br>3. 另開無痕視窗打開首頁 | 顯示「已為 示範學生 01（student01）check-in 到重訓室」；「目前場內」多一筆；首頁重訓室人數由 0 變 1（重新整理後） |  |  |  |  |
| S3-02 | S3 / FP-19 | 1. 接 S3-01，再幫「示範學生 01」check-in 到「羽球場」 | 被拒絕，顯示「示範學生 01 目前已在重訓室，需要先 check-out 才能再 check-in」；兩個場地人數都不變 |  |  |  |  |
| S3-03 | S3 / FP-19 | 1. 停止伺服器，執行 `node -e "const {db}=require('./src/db'); db.prepare('UPDATE venues SET current_count = capacity WHERE venue_id = 4').run()"` 把排球場設成已滿（示範學生只有 6 位，無法從畫面填滿 12 人；這會讓人數和 visits 不一致，測完請刪除 `data/` 重來），再 `npm start`<br>2. 登入後幫「示範學生 02」check-in 到「排球場」 | 被拒絕，顯示「排球場已滿，可加入候補（12 / 12 人）」；排球場人數仍是 12；「目前場內」沒有新增示範學生 02 |  |  |  |  |
| S3-04 | S3 / FP-19 | 1. 不選學生或不選場地，直接按 Check-in<br>2. 在瀏覽器開發者工具把學生選單某個選項的 value 改成 `nobody`，選它並選一個場地，按 Check-in | 第 1 步留在櫃台頁，顯示「請選擇學生和場地」；第 2 步顯示「查無此學生帳號」；人數都不變 |  |  |  |  |
| S3-05 | S3 / FP-19 | 1. 登出，直接打開 `/staff`<br>2. 用 `student01` / `student-demo` 登入後打開 `/staff` | 第 1 步被導到登入頁；第 2 步顯示「沒有權限」，看不到 check-in 表單 |  |  |  |  |
| S3-06 | S3 / FP-19 | 1. 完成 S3-01 後停止伺服器，再 `npm start`<br>2. 打開首頁和 `/staff` | 重開後重訓室人數和「目前場內」名單都還在 |  |  |  |  |
| S5-01 | S5 / FP-8 | 1. 視窗 A 打開首頁（不登入），確認顯示「● 即時更新中」<br>2. 視窗 B 用 `staff01` / `staff-demo` 登入 `/staff`，幫「示範學生 01」check-in 到「重訓室」<br>3. 不要重新整理，看視窗 A | 視窗 A 的重訓室在 1 秒內由 0 變 1，進度條也跟著變 |  |  |  |  |
| S5-02 | S5 / FP-8 | 1. 再開視窗 C 也打開首頁<br>2. 在視窗 B 幫「示範學生 02」check-in 到「羽球場」 | 視窗 A 和 C 的羽球場都在 1 秒內變成 1 |  |  |  |  |
| S5-03 | S5 / FP-8 | 1. 視窗 A 開著首頁，停止伺服器<br>2. 等 3 秒，再 `npm start`<br>3. 看視窗 A，再到視窗 B 重新登入並 check-in 一位學生 | 停止時顯示「○ 重新連線中…」；重開後自動變回「● 即時更新中」，人數正確，之後的 check-in 也會即時更新，全程不用重新整理 |  |  |  |  |

## FP-5 implementation verification — 2026-12-10

Executed by Codex (implementation author); these results do not replace the non-author FP-18 acceptance test.

| Check | Actual result | Evidence |
| --- | --- | --- |
| Existing auth and smoke tests plus dashboard integration | 13/13 pass, Node 24.22.3, Windows | `node --test` |
| Anonymous access, four venues and capacities, Demo data | Pass | `test/venues.test.js` |
| Weight room counts 0, 17, 18, 26, 27, 30 | green, green, yellow, yellow, red, red | `test/venues.test.js` |
| Reload and restart against the same SQLite file | Counts preserved across independent Node processes | `test/venues.test.js` |
| Partial seed and invalid counts | Missing venue restored; existing count retained; negative/over-capacity/fractional counts rejected | `test/venues.test.js` |
| Chrome desktop 1536px / mobile 375px | Four cards, two / one columns, no horizontal overflow, no console errors | Local browser inspection at port 3315 |

Independent tester: pending. Re-run the above acceptance checks and record reviewer name/results before marking FP-5 Done.

## 重測紀錄 (Retests)

| Test ID | 修正內容 / PR | 重測結果 | 測試者 | 日期 |
| --- | --- | --- | --- | --- |
|  |  |  |  |  |
