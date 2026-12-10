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
| S12-01 | S12 / FP-27 (FP-28) | 1. 視窗 A（未登入）打開首頁 `/`；視窗 B 用 `staff01` 登入 `/staff`，先幫「示範學生 01」check-in 到「重訓室」<br>2. 視窗 B 將重訓室依序切換為「課程使用中」、「維護中」，再切回「開放中」<br>3. 不重新整理視窗 A，檢查狀態文字、人數與場內名單 | 公開看板即時更新為「課程使用中」→「維護中」→「開放中 · 可入場」，重訓室人數維持 `1 / 30` 且場內名單仍保留示範學生 01 | 切換 3 種狀態後，視窗 A 不重新整理即在 326–341 ms 內更新為「課程使用中」→「維護中」→「開放中 · 可入場」，重訓室人數維持 `1 / 30`、場內名單仍保留示範學生 01 | Pass | 彭權毅 / 2026-12-10 | [櫃台切換狀態](evidence/s12/s12-01-staff-status.jpg)、[看板即時更新](evidence/s12/s12-01-dashboard-live.jpg) |
| S12-02 | S12 / FP-27 (FP-28) | 1. 未登入直接 `POST /staff/venues/1/availability`（設為「維護中」）<br>2. 用 `student01` 登入後直接 `POST /staff/venues/1/availability`<br>3. 將排球場設為滿額（12 / 12）且狀態為「開放中」，檢視公開看板 | 未登入導向登入頁（302）；學生被拒（403）；滿額場地顯示「開放中 · 已滿」，不顯示「可入場」 | 未登入回傳 HTTP 302；`student01` 回傳 HTTP 403；排球場 12/12 時看板顯示「開放中 · 已滿」，未顯示「可入場」 | Pass | 彭權毅 / 2026-12-10 | [滿額不顯示可入場](evidence/s12/s12-02-full-not-admissible.jpg) |
| S12-03 | S12 / FP-27 (FP-28) | 1. 將重訓室設為「課程使用中」，幫「示範學生 02」check-in 到重訓室<br>2. 改設為「維護中」再試 check-in<br>3. 切回「開放中」後再次幫「示範學生 02」check-in 到重訓室 | 「課程使用中」與「維護中」皆拒絕並顯示暫停入場原因；切回「開放中」後 check-in 成功，人數 +1 | 依序顯示「重訓室目前課程使用中，暫停入場」、「重訓室目前維護中，暫停入場」（人數不變）；切回「開放中」後顯示「已為 示範學生 02（student02）check-in 到重訓室」，人數由 1 變 2 | Pass | 彭權毅 / 2026-12-10 | [暫停入場拒絕](evidence/s12/s12-03-closed-rejected.jpg)、[恢復開放成功](evidence/s12/s12-03-reopened-success.jpg) |
| S12-04 | S12 / FP-27 (FP-28) | 1. 設羽球場為「課程使用中」、桌球室為「維護中」（重訓室維持「開放中」且 2/30 人），按 F5 重新整理<br>2. 停止伺服器並重新執行 `npm start`（同一 SQLite 資料庫），重開首頁與 `/staff` | 重新整理與重開伺服器後，四個場地的開放狀態與人數皆與重開前完全一致 | 重開前後首頁皆維持重訓室（開放中 · 可入場、2/30）、羽球場（課程使用中、0/24）、桌球室（維護中、0/16）、排球場（開放中 · 可入場、0/12），`/staff` 下拉狀態同步保留 | Pass | 彭權毅 / 2026-12-10 | [重開後首頁](evidence/s12/s12-04-restart-dashboard.jpg)、[重開後櫃台](evidence/s12/s12-04-restart-staff.jpg) |
| S12-05 | S12 / FP-27 (FP-28) | 場地切換為「課程使用中」或「維護中」後，由櫃台為已在場內的學生執行 check-out | 暫停進場期間，場內學生仍可正常 check-out（人數 -1） | 待與 FP-7（check-out）整合後執行驗證 | 待測 | 彭權毅 / 2026-12-10 | 依 FP-28 說明暫標待測（FP-7 尚未合併） |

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
