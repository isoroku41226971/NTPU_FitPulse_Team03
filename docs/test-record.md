# Test Record — NTPU FitPulse

每個測試案例記錄：測試 ID、對應 Story key、步驟/輸入、預期結果、實際結果、Pass/Fail、測試者（不是作者）、證據。
測試案例在對應 Story 的 PR 中新增；結果由實際執行的人填寫，不預先填入。

## 測試環境

| 項目 | 內容 |
| --- | --- |
| 版本 | `main` 的 commit：`5d446bc` |
| 執行方式 | `npm install` → `npm test`（27/27 pass）→ `npm start` → http://localhost:3000 |
| 資料庫 | 測試前先停止伺服器並刪除 `data/` 資料夾，從空資料庫開始 |
| 瀏覽器 | Google Chrome（Windows 桌面版） |

## 驗收測試紀錄 (S1, S2, S3, S5, S12)

S1、S2、S3、S5 在上方的 `5d446bc` 測試；S12 由 PR 8 在 FP-27 分支上測試（合併 PR 7 和 PR 8 時把兩張表接在一起，內容未改）。

| Test ID | Story | Steps / input | Expected | Actual | Pass/Fail | Tester | Evidence |
| --- | --- | --- | --- | --- | --- | --- | --- |
| S1-01 | S1 / FP-4 (FP-16) | 1. 打開 `/login`，用 `staff01` / `staff-demo` 登入<br>2. 登出後用 `student01` / `student-demo` 登入 | `staff01` 登入後導向 `/staff` 並顯示「櫃台專區」；`student01` 登入後導向首頁 `/`，導覽列顯示「示範學生 01」與登出按鈕 | `staff01` 登入後導向 `/staff` 顯示櫃台專區與「櫃台人員 01」；`student01` 登入後導向 `/`，導覽列顯示「示範學生 01」與登出按鈕 | Pass | 彭權毅 / 2026-12-10 | [staff 登入](evidence/s1/s1-01-staff-login.jpg)、[student 登入](evidence/s1/s1-01-student-login.jpg) |
| S1-02 | S1 / FP-4 (FP-16) | 1. 在 `/login` 留空帳號與密碼送出<br>2. 輸入 `staff01` / `wrong-pass` 送出<br>3. 輸入 `nobody` / `staff-demo` 送出 | 皆留在 `/login` 並顯示錯誤訊息；錯誤密碼與不存在帳號顯示相同錯誤訊息 | 空白欄位顯示「請輸入帳號和密碼」；`staff01` 錯誤密碼與不存在帳號 `nobody` 皆顯示「帳號或密碼錯誤」 | Pass | 彭權毅 / 2026-12-10 | [錯誤登入截圖](evidence/s1/s1-02-invalid-login.jpg) |
| S1-03 | S1 / FP-4 (FP-16) | 1. 未登入時直接打開 `/staff`<br>2. 用 `student01` / `student-demo` 登入後打開 `/staff`<br>3. 學生身分直接 `POST /staff/check-in` | 未登入導向 `/login`；學生開 `/staff` 顯示 403「沒有權限」；學生送出 check-in 回傳 HTTP 403 | 未登入導向 `/login?next=%2Fstaff`；學生開 `/staff` 顯示「沒有權限」；學生 `POST /staff/check-in` 回傳 HTTP 403 | Pass | 彭權毅 / 2026-12-10 | [學生 403 截圖](evidence/s1/s1-03-student-403.jpg) |
| S1-04 | S1 / FP-4 (FP-16) | 1. 用 `staff01` 登入並保存 session cookie，確認可存取 `/staff`<br>2. 按登出<br>3. 用登出前的舊 cookie 再次存取 `/staff` | 登出前存取 `/staff` 回傳 200；登出後舊 cookie 失效，存取 `/staff` 被導向 `/login` | 登出前 `/staff` 回傳 200；登出後使用舊 cookie 存取 `/staff` 回傳 302 並導向 `/login?next=%2Fstaff` | Pass | 彭權毅 / 2026-12-10 | [登出後畫面](evidence/s1/s1-04-after-logout.jpg) |
| S2-01 | S2 / FP-5 (FP-18) | 1. 刪除 `data/` 後啟動 `npm start`，未登入直接打開首頁 `/`<br>2. 分別以桌機寬度（1536px）與手機寬度（375px）檢視 | 免登入可看到 4 個場地（重訓室 0/30、羽球場 0/24、桌球室 0/16、排球場 0/12）、頁面標示 `Demo data`、無水平捲軸、無 console error | 顯示 4 張場地卡片與 `Demo data` 標示；1536px 與 375px 皆無水平捲軸，console error 為 0 | Pass | 彭權毅 / 2026-12-10 | [桌機版看板](evidence/s2/s2-01-dashboard-desktop.jpg)、[手機版看板](evidence/s2/s2-01-dashboard-mobile.jpg) |
| S2-02 | S2 / FP-5 (FP-18) | 1. 透過 SQLite 將重訓室（上限 30）人數依序設為 0、17、18、26、27、30 並檢視首頁<br>2. 將 4 場地分別設為 17/30、15/24、15/16、0/12 檢視顏色與標籤 | `<60%` 顯示綠色（空間充裕）、`60%–<90%` 顯示黃色（較為擁擠）、`>=90%` 顯示紅色（接近滿額） | 重訓室 0、17 顯示綠色「空間充裕」；18、26 顯示黃色「較為擁擠」；27、30 顯示紅色「接近滿額」；四場地顏色與標籤皆符合門檻 | Pass | 彭權毅 / 2026-12-10 | [擁擠度門檻截圖](evidence/s2/s2-02-thresholds.jpg) |
| S2-03 | S2 / FP-5 (FP-18) | 1. 接 S2-02（重訓室 17/30、羽球場 15/24、桌球室 15/16、排球場 0/12），按 F5 重新整理<br>2. 停止伺服器並重新執行 `npm start`，再打開首頁 | 重新整理與重開伺服器後，4 個場地人數與顏色皆與重開前相同 | 重開前後 4 個場地皆維持重訓室 17/30、羽球場 15/24、桌球室 15/16、排球場 0/12，資料持久化正常 | Pass | 彭權毅 / 2026-12-10 | [重開後看板](evidence/s2/s2-03-restart-persist.jpg) |
| S3-01 | S3 / FP-19 (FP-20) | 1. 用 `staff01` / `staff-demo` 登入，打開 `/staff`<br>2. 學生選「示範學生 01」、場地選「重訓室」，按 Check-in<br>3. 另開無痕視窗打開首頁 | 顯示「已為 示範學生 01（student01）check-in 到重訓室」；「目前場內」多一筆；首頁重訓室人數由 0 變 1（重新整理後） | 櫃台頁顯示「已為 示範學生 01（student01）check-in 到重訓室」，「目前場內（1 人）」新增示範學生 01（重訓室）；無痕首頁重訓室顯示 `1 / 30 人` | Pass | 彭權毅 / 2026-12-10 | [櫃台 check-in](evidence/s3/s3-01-staff-checkin.jpg)、[首頁人數](evidence/s3/s3-01-home-count.jpg) |
| S3-02 | S3 / FP-19 (FP-20) | 1. 接 S3-01，再幫「示範學生 01」check-in 到「羽球場」 | 被拒絕，顯示「示範學生 01 目前已在重訓室，需要先 check-out 才能再 check-in」；兩個場地人數都不變 | 被拒絕並顯示「示範學生 01 目前已在重訓室，需要先 check-out 才能再 check-in」，重訓室維持 1、羽球場維持 0 | Pass | 彭權毅 / 2026-12-10 | [重複入場拒絕](evidence/s3/s3-02-already-inside.jpg) |
| S3-03 | S3 / FP-19 (FP-20) | 1. 停止伺服器，執行 `node -e "const {db}=require('./src/db'); db.prepare('UPDATE venues SET current_count = capacity WHERE venue_id = 4').run()"` 把排球場設成已滿（示範學生只有 6 位，無法從畫面填滿 12 人；這會讓人數和 visits 不一致，測完請刪除 `data/` 重來），再 `npm start`<br>2. 登入後幫「示範學生 02」check-in 到「排球場」 | 被拒絕，顯示「排球場已滿，可加入候補（12 / 12 人）」；排球場人數仍是 12；「目前場內」沒有新增示範學生 02 | 被拒絕並顯示「排球場已滿，可加入候補（12 / 12 人）」，排球場人數維持 12，「目前場內」未新增示範學生 02（測後已清除 `data/`） | Pass | 彭權毅 / 2026-12-10 | [滿額拒絕截圖](evidence/s3/s3-03-full-venue.jpg) |
| S3-04 | S3 / FP-19 (FP-20) | 1. 不選學生或不選場地，直接按 Check-in<br>2. 在瀏覽器開發者工具把學生選單某個選項的 value 改成 `nobody`，選它並選一個場地，按 Check-in | 第 1 步留在櫃台頁，顯示「請選擇學生和場地」；第 2 步顯示「查無此學生帳號」；人數都不變 | 第 1 步留在 `/staff` 顯示「請選擇學生和場地」；第 2 步顯示「查無此學生帳號」，各場地人數皆不變 | Pass | 彭權毅 / 2026-12-10 | [未選擇欄位](evidence/s3/s3-04-empty.jpg)、[查無學生帳號](evidence/s3/s3-04-nobody.jpg) |
| S3-05 | S3 / FP-19 (FP-20) | 1. 登出，直接打開 `/staff`<br>2. 用 `student01` / `student-demo` 登入後打開 `/staff` | 第 1 步被導到登入頁；第 2 步顯示「沒有權限」，看不到 check-in 表單 | 第 1 步導向 `/login?next=%2Fstaff`；第 2 步顯示「沒有權限」，頁面無 check-in 表單 | Pass | 彭權毅 / 2026-12-10 | [學生無權限截圖](evidence/s3/s3-05-student-forbidden.jpg) |
| S3-06 | S3 / FP-19 (FP-20) | 1. 完成 S3-01 後停止伺服器，再 `npm start`<br>2. 打開首頁和 `/staff` | 重開後重訓室人數和「目前場內」名單都還在 | 重開後首頁重訓室維持 `1 / 30 人`，登入 `/staff` 後「目前場內」仍保留示範學生 01（重訓室） | Pass | 彭權毅 / 2026-12-10 | [重開後首頁](evidence/s3/s3-06-restart-home.jpg)、[重開後櫃台](evidence/s3/s3-06-restart-staff.jpg) |
| S5-01 | S5 / FP-8 (FP-24) | 1. 視窗 A 打開首頁（不登入），確認顯示「● 即時更新中」<br>2. 視窗 B 用 `staff01` / `staff-demo` 登入 `/staff`，幫「示範學生 01」check-in 到「重訓室」<br>3. 不要重新整理，看視窗 A | 視窗 A 的重訓室在 1 秒內由 0 變 1，進度條也跟著變 | 視窗 A 初始顯示「● 即時更新中」；check-in 後不重新整理，視窗 A 重訓室在約 358 ms 內由 0 變 `1 / 30 人` 且進度條同步更新 | Pass | 彭權毅 / 2026-12-10 | [即時更新視窗 A](evidence/s5/s5-01-live-update.jpg) |
| S5-02 | S5 / FP-8 (FP-24) | 1. 再開視窗 C 也打開首頁<br>2. 在視窗 B 幫「示範學生 02」check-in 到「羽球場」 | 視窗 A 和 C 的羽球場都在 1 秒內變成 1 | 視窗 A（約 312 ms）與視窗 C（約 313 ms）皆在 1 秒內將羽球場更新為 `1 / 24 人` | Pass | 彭權毅 / 2026-12-10 | [視窗 A](evidence/s5/s5-02-window-a.jpg)、[視窗 C](evidence/s5/s5-02-window-c.jpg) |
| S5-03 | S5 / FP-8 (FP-24) | 1. 視窗 A 開著首頁，停止伺服器<br>2. 等 3 秒，再 `npm start`<br>3. 看視窗 A，再到視窗 B 重新登入並 check-in 一位學生 | 停止時顯示「○ 重新連線中…」；重開後自動變回「● 即時更新中」，人數正確，之後的 check-in 也會即時更新，全程不用重新整理 | 停止伺服器後視窗 A 顯示「○ 重新連線中…」；3 秒後重開自動恢復「● 即時更新中」且人數維持正確；視窗 B 幫示範學生 03 check-in 到桌球室後，視窗 A 免重新整理即更新為 `1 / 16 人` | Pass | 彭權毅 / 2026-12-10 | [斷線重連中](evidence/s5/s5-03-reconnecting.jpg)、[重連後即時更新](evidence/s5/s5-03-reconnected-live.jpg) |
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

Independent tester: completed by 彭權毅 on 2026-12-10 (see `S2-01` to `S2-03` above; all Pass with screenshot evidence).

## S4 / FP-7 implementation verification (FP-21) — 2026-12-11

Base: `063e36a` (current main, includes the supplied `c53cdf9` and integrated S3/S5/S12).
Executed by Codex (implementation assistant); not an independent member's acceptance test.
Environment: Windows, Node 24.22.3, SQLite; automated tests use isolated databases.
Command: `npm test` (`node --test`) — **45/45 passed**, including 10 new S4 cases.

| Test ID | Steps / input | Expected | Actual | Result | Tester |
| --- | --- | --- | --- | --- | --- |
| S4-01 | Check in 2 students at weight room and 1 at badminton; check out student01; refresh success page twice | Weight room 2→1, badminton stays 1; departure saved; student01 removed from active list; dashboard correct | All assertions pass; refreshing does not repeat checkout | Pass | Codex, implementation verification |
| S4-02 | Submit a completed visit and an unknown visit | 409 with absent/already-out message; counts and departure unchanged | Both rejected, count stays 0 | Pass | Codex, implementation verification |
| S4-03 | staff01 and staff02 submit the same visit concurrently | Exactly one success; other student remains inside | 303 + 409; count stays 1 | Pass | Codex, implementation verification |
| S4-04 | Check out, check in elsewhere, submit the old visit again | Reject stale form; new visit stays open | 409; new venue stays at 1 | Pass | Codex, implementation verification |
| S4-05 | Guest, student, missing/invalid visit ID | Redirect/403/400; no writes | All pass | Pass | Codex, implementation verification |
| S4-06 / S12-05 | Close venue for class/maintenance and reduce capacity below occupancy; check out | Departure remains allowed | Both statuses permit departure; counts 2→1→0 | Pass | Codex, implementation verification |
| S4-07 | Simulate failure of the count write using a temporary DB trigger | Roll back both writes | Departure remains NULL; count stays 1 | Pass | Codex, implementation verification |
| S4-08 | Open staff page with an active visit | Accessible button targets that visit | Form and accessible label present | Pass | Codex, implementation verification |
| S4-09 | Open 2 SSE streams; check out from full venue; repeat | Both receive 0/green/available within 1 second; repeat emits no update | All assertions pass | Pass | Codex, implementation verification |
| S4-10 | Check out, close DB, start a new app process against same file | Departure and counts persist | Saved visit rows and counts match exactly | Pass | Codex, implementation verification |

Evidence: `test/check-out.test.js` (9 tests), `test/live.test.js` (S4-09).
Browser verification (Codex, in-app browser, local port 3317): logged in as staff01,
checked student01 into the weight room (0→1), clicked Check-out (1→0 without
refreshing the separate dashboard); success showed departure time, active list
was empty. A second stale staff tab was rejected with the absent/already-out
message and the dashboard remained 0. No console errors on the success tab.

### Independent acceptance — pending FP-22

These rows are intentionally pending; the author/helper must not sign as another tester.
The existing S12-05 member-test row above remains pending until that member reruns it.

| Test ID | Story | Steps / input | Expected | Actual | Pass/Fail | Tester | Evidence |
| --- | --- | --- | --- | --- | --- | --- | --- |
| S4-AC1 | S4 / FP-7 | staff01 checks in student01, then clicks their Check-out button | Count -1, departure time saved, active row removed | 待組員實測 | 待測 | 待指定非作者 | 待附截圖 |
| S4-AC2 | S4 / FP-7 | Open two staff tabs before departure, check out in one, then submit the other | Rejected with message; count never decremented twice | 待組員實測 | 待測 | 待指定非作者 | 待附截圖 |
| S4-AC3 | S4 / FP-7 | Keep a separate public dashboard open during checkout; refresh and restart afterwards | Correct count immediately and after reload/restart | 待組員實測 | 待測 | 待指定非作者 | 待附截圖 |

## S8 空位保留給候補第一位 — 待測

測試案例由作者（陳泓青）新增；Actual、Pass/Fail、Tester、Evidence 由作者以外的成員實測後填寫（FP-54）。自動測試在 `test/holds.test.js`。準備：刪除 `data/` 後 `npm start`；一個瀏覽器用 `staff01` / `staff-demo` 開 `/staff`，另一個瀏覽器（或無痕視窗）用學生帳號開首頁。截圖請包含排球場卡片。

| Test ID | Story | Steps / input | Expected | Actual | Pass/Fail | Tester | Evidence |
| --- | --- | --- | --- | --- | --- | --- | --- |
| S8-01 | S8（AC1） | 1. 櫃台把排球場臨時容量設為 1，幫「示範學生 02」check-in 到排球場<br>2. `student01` 登入首頁，在排球場按「加入候補」<br>3. 櫃台幫「示範學生 02」check-out，學生頁面不要重新整理 | 學生頁面自動出現「排球場的名額保留給你，請在 HH:MM 前到櫃台 check-in」（HH:MM 是 10 分鐘後）；排球場卡片顯示「1 個名額保留給候補中」、「開放中 · 名額保留給候補」 |  |  |  |  |
| S8-02 | S8（AC2） | 接 S8-01，櫃台幫「示範學生 03」check-in 到排球場 | 被拒絕，顯示「排球場的空位保留給候補學生示範學生 01，HH:MM 前未報到才會釋出」；人數不變 |  |  |  |  |
| S8-03 | S8（AC1） | 接 S8-02，櫃台幫「示範學生 01」check-in 到排球場 | 成功；學生頁面的保留提示自動消失，卡片顯示 1 / 1 人 |  |  |  |  |
| S8-04 | S8（AC3） | 重做 S8-01（`student01` 第 1 位、`student02` 第 2 位候補），check-out 後等 10 分鐘以上，再重新整理 `student01` 的首頁 | `student01` 看到「排球場保留給你的名額已在 HH:MM 過期，已讓給下一位。」；`student02` 的頁面出現保留提示 |  |  |  |  |
| S8-05 | S8 + S9 | 重做 S8-01，但先讓 `student01` 當天 check-in、check-out 共 3 次，再讓 `student02` 也加入候補，然後 check-out | `student01` 被移出候補並看到「你今天已 check-in 3 次，已移出排球場的候補。」；名額保留給 `student02` |  |  |  |  |

## S9 每日 check-in 上限 — 待測

測試案例由作者（梁文智）新增；Actual、Pass/Fail、Tester、Evidence 由作者以外的成員實測後填寫。自動測試在 `test/daily-limit.test.js`。

| Test ID | Story | Steps / input | Expected | Actual | Pass/Fail | Tester | Evidence |
| --- | --- | --- | --- | --- | --- | --- | --- |
| S9-01 | S9（AC1） | 1. 刪除 `data/` 後 `npm start`，用 `staff01` / `staff-demo` 登入並打開 `/staff`<br>2. 幫「示範學生 01」check-in 到重訓室，再按 Check-out；重複共 3 次（可換不同場地）<br>3. 第 4 次幫「示範學生 01」check-in | 前 3 次都成功；第 4 次被拒絕，顯示「示範學生 01 今天已 check-in 3 次，已達每日上限 3 次，明天才能再 check-in」；「目前場內」沒有新增，首頁人數不變 |  |  |  |  |
| S9-02 | S9（AC1） | 1. 接 S9-01，幫「示範學生 02」check-in 到重訓室 | 成功（上限是每位學生各自計算） |  |  |  |  |
| S9-03 | S9（AC3） | 1. 重新開始（刪除 `data/`）。幫「示範學生 03」check-in、check-out 兩次<br>2. 第 3 次 check-in 後按 Check-out<br>3. 再幫「示範學生 03」check-in | 第 3 步被拒絕並顯示已達每日上限 3 次（check-out 不會退回次數） |  |  |  |  |
| S9-04 | S9（AC2） | 1. 接 S9-01，停止伺服器，執行<br>`node -e "const {db}=require('./src/db'); db.prepare(\"UPDATE visits SET checked_in_at = datetime(checked_in_at, '-1 day'), checked_out_at = datetime(checked_out_at, '-1 day')\").run()"`<br>把所有紀錄改成昨天，再 `npm start`<br>2. 幫「示範學生 01」check-in | 成功（隔天重新計算）；之後當天仍然最多 3 次 |  |  |  |  |

## 重測紀錄 (Retests)

| Test ID | 修正內容 / PR | 重測結果 | 測試者 | 日期 |
| --- | --- | --- | --- | --- |
|  |  |  |  |  |
