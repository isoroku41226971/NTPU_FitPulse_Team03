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

## 驗收測試紀錄 (S1, S2, S3, S5, S6, S12, S17, S18, S19)

S1、S2、S3、S5 在上方的 `5d446bc` 測試；S12 由 PR 8 在 FP-27 分支上測試（合併 PR 7 和 PR 8 時把兩張表接在一起，內容未改）；S6、S17、S18、S19 於 2026-12-11 在 `main` commit `063e36a`（`npm test` 35/35 pass）執行測試。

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
| S12-05 | S12 / FP-27 (FP-28) | 場地切換為「課程使用中」或「維護中」後，由櫃台為已在場內的學生執行 check-out | 暫停進場期間，場內學生仍可正常 check-out（人數 -1） | 在 `main`（`080c43d`，含 FP-21 check-out）實測：先幫示範學生 01 check-in 重訓室，再切為「維護中」後執行 check-out，成功顯示「已為 示範學生 01（student01）check-out 離開重訓室」，場內名單清空，首頁重訓室維持「維護中」且人數由 1 降為 `0 / 30 人` | Pass | 彭權毅 / 2026-12-11 | [維護中正常 check-out](evidence/s12/s12-05-closed-checkout.jpg) |
| S6-auto | S6 / FP-9 (FP-26) | 在 PR #14（`feature/FP-25-concurrency` commit `6b22b3a`）本機執行 `node --test test/concurrency.test.js` 與 `npm test` | 多條平行連線（worker threads）同時搶最後 1 個名額：3 項併發測試全數通過（等鎖回 `full` 不噴 `SQLITE_BUSY`、8 併發 5 輪每輪皆僅 1 成功 7 `full`、臨時容量亦同），完整套件 38/38 pass | `node --test test/concurrency.test.js` 3/3 通過（597.8 ms / 616.7 ms / 141.7 ms）；完整 `npm test` 38/38 全數通過 | Pass | 彭權毅 / 2026-12-11 | `node --test test/concurrency.test.js`（PR #14 `6b22b3a`） |
| S6-mutation | S6 / FP-9 (FP-26) | 在 `src/visits.js` 將 `checkInTransaction.immediate(` 暫改為 `checkInTransaction.deferred(`，重跑 `node --test test/concurrency.test.js`，確認失敗後還原 `src/visits.js` | 改為 `.deferred(` 後 3 項併發測試應全部失敗（證明測試確實能抓到沒有 write lock 的併發問題），還原後恢復 3/3 通過 | 改為 `.deferred(` 後 3/3 全部失敗（皆拋出 `SQLITE_BUSY` / `SQLITE_BUSY_SNAPSHOT`：`pass 0, fail 3`）；已還原 `src/visits.js` | Pass | 彭權毅 / 2026-12-11 | `node --test test/concurrency.test.js` mutation 驗證（PR #14 `6b22b3a`） |
| S17-01 | S17 / FP-37 (FP-40) | 學生登入 `/reports` 送出 1 筆 JPG（≤2 MB）、1 筆 PNG（≤2 MB，同場地同分類）與 1 筆純文字回報；櫃台檢查待處理通知數與 `/staff/reports` 列表 | 3 筆皆送出成功，待處理數 +3；照片正確對應各自回報，純文字回報可正常檢視 | 3 筆皆顯示「已送出回報，櫃台會收到站內通知。」；`/staff/reports/pending-count` 為 3；櫃台列表正確顯示 2 張照片（JPG/PNG 載入正常）與 1 筆純文字回報 | Pass | 彭權毅 / 2026-12-11 | [學生送出](evidence/s17/s17-01-student-submit.jpg)、[櫃台回報列表](evidence/s17/s17-01-staff-list.jpg) |
| S17-02 | S17 / FP-37 (FP-40) | 學生分別上傳超過 2 MB 的圖片與純文字改副檔名為 `.jpg` 的檔案送出回報 | 顯示檔案大小或格式錯誤，整筆回報拒絕，待處理通知數不增加 | 超過 2 MB 顯示「照片太大，請改用不超過 2 MB 的 JPG 或 PNG。」；假 `.jpg` 顯示「請選擇有效的 JPG 或 PNG 照片。」；待處理數維持 3 | Pass | 彭權毅 / 2026-12-11 | [檔案過大錯誤](evidence/s17/s17-02-oversize.jpg)、[格式無效錯誤](evidence/s17/s17-02-invalid-format.jpg) |
| S17-03 | S17 / FP-37 (FP-40) | 從櫃台列表取得附件網址 `/staff/reports/1/photo`，分別以櫃台、學生與未登入視窗開啟 | 櫃台可正常檢視（200）；學生回傳 403；未登入導向登入頁（302） | 櫃台存取 `/staff/reports/1/photo` 回傳 HTTP 200 且圖片正常顯示；學生存取回傳 HTTP 403「Forbidden」；未登入訪客回傳 HTTP 302 並導向 `/login?next=%2Fstaff%2Freports%2F1%2Fphoto` | Pass | 彭權毅 / 2026-12-11 | [櫃台 200 看圖](evidence/s17/s17-03-staff-photo.jpg)、[學生 403](evidence/s17/s17-03-student-403.jpg)、[訪客導向登入頁](evidence/s17/s17-03-guest-login.jpg) |
| S17-04 | S17 / FP-37 (FP-40) | 櫃台在 `/staff/reports` 將同場地同分類的回報 #2（PNG）合併至回報 #1（JPG），檢視合併後畫面與待處理數 | 被合併回報顯示「已併入 回報 #1」，原文字與照片保留，待處理數由 3 減為 2 | 回報 #2 顯示「已併入 回報 #1 · 待處理」，原說明文字與 PNG 照片皆完整保留，待處理數由 3 降為 2 | Pass | 彭權毅 / 2026-12-11 | [合併回報畫面](evidence/s17/s17-04-merged.jpg) |
| S17-05 | S17 / FP-37 (FP-40) | 新增不同場地（羽球場/器材故障）與不同分類（重訓室/環境問題）回報，確認 #1 的合併候選名單；將主回報 #1 標記已處理並重整 | 合併候選名單排除不同場地/分類與已合併項目；標記 #1 已處理後，#1 與被合併的 #2 同時顯示「已處理」，待處理數減少 1 | #1 合併選單僅包含同場地同分類且未合併的 #3；標記 #1 已處理後，#1 與 #2 皆顯示「已處理」，待處理數由 4 降為 3 | Pass | 彭權毅 / 2026-12-11 | [主回報與合併項同步已處理](evidence/s17/s17-05-resolved-merged.jpg) |
| S18-01 | S18 / FP-38 (FP-41) | 保持未登入首頁開啟，櫃台將羽球場切為「維護中」；跨過下一分鐘後再以相同狀態儲存一次；重新整理並用同一 DB 重開伺服器 | 首次切換即時更新為「維護中」並顯示變更時間；相同狀態重存、重整與重開後皆保留原本變更時間 | 切換後首頁即時顯示「狀態自 2026-12-11 22:25」；跨至 22:26 重存相同狀態、重整及重開伺服器後皆維持「狀態自 2026-12-11 22:25」未被覆蓋 | Pass | 彭權毅 / 2026-12-11 | [狀態變更時間](evidence/s18/s18-01-status-timestamp.jpg)、[重開後保留時間](evidence/s18/s18-01-restart-preserved.jpg) |
| S18-02 | S18 / FP-38 (FP-41) | 在 `/staff/bulletins` 發布 2 天後（重訓室）與 8 天後（桌球室）兩則「場地可能停開」訊息，檢視未登入首頁 | 2 天後預告立即顯示於跑馬燈（含場地與起訖時間）；8 天後預告尚未顯示；排程訊息不改變重訓室目前開放狀態 | 首頁跑馬燈立即顯示「重訓室可能暫停開放（2026-12-13 22:26 ～ 2026-12-14 00:26）：器材年度保養」；8 天後預告未出現；重訓室狀態維持「開放中 · 可入場」 | Pass | 彭權毅 / 2026-12-11 | [櫃台排程列表](evidence/s18/s18-02-bulletins-staff.jpg)、[首頁 7 天預告](evidence/s18/s18-02-homepage-preview.jpg) |
| S18-03 | S18 / FP-38 (FP-41) | 發布一則尚未開始的「校園資訊」，確認開始前不顯示；進入有效時間後確認顯示，並保持首頁不重整等待到期 | 開始前不顯示；開始後出現在跑馬燈輪播中；過了結束時間後免重整自動消失 | 開始前未出現在首頁；進入區間後首頁跑馬燈顯示「校園資訊：限時校園快訊（到期自動消失測試）」；過了結束時間後免重新整理即自動從首頁消失（`#dashboard-bulletins` 隱藏） | Pass | 彭權毅 / 2026-12-11 | [生效中跑馬燈](evidence/s18/s18-03-active.jpg)、[到期後自動消失](evidence/s18/s18-03-expired.jpg) |
| S18-04 | S18 / FP-38 (FP-41) | 至少 2 則生效訊息時，點「暫停輪播」等一個週期（>6 秒）、點「下一則」與「繼續輪播」；櫃台編輯其中一則再撤下 | 暫停時停留在同一則、下一則手動切換、繼續恢復輪播；編輯後首頁即時更新文字，撤下後移除 | `1 / 2` 狀態下點「暫停輪播」按鈕改為「繼續輪播」且超過 6.5 秒未跳動；點「下一則」成功切換；編輯後即時更新為「（已更新）」，撤下後立即移除 | Pass | 彭權毅 / 2026-12-11 | [暫停輪播控制](evidence/s18/s18-04-controls-paused.jpg)、[編輯並撤下後首頁](evidence/s18/s18-04-edited-withdrawn.jpg) |
| S18-05 | S18 / FP-38 (FP-41) | 送出結束早於開始且未選場地的「場地可能停開」訊息；以學生與未登入身分開啟 `/staff/bulletins` | 表單顯示錯誤且不新增訊息；學生回傳 403；未登入導向登入頁（302） | 顯示「請填寫有效類型、1–180 字訊息及起訖時間。可能停開訊息須選擇場地。」；學生存取回傳 403；未登入回傳 302 | Pass | 彭權毅 / 2026-12-11 | [無效表單驗證](evidence/s18/s18-05-invalid-form.jpg) |
| S19-01 | S19 / FP-39 (FP-42) | 櫃台不選日期開啟 `/staff/daily-usage` 確認預設日期；幫 2 位學生 check-in 重訓室後重新查詢今日 | 預設日期為伺服器今日；重訓室進場人次 = 2、最高同時在場人數 = 2，其餘無紀錄場地為 0 | 預設日期為 `2026-12-11`（今日）；check-in 2 人後重訓室顯示進場人次 `2`、最高同時在場人數 `2`、暫停入場 `0 分`，其餘三場地皆為 `0` | Pass | 彭權毅 / 2026-12-11 | [今日使用日報](evidence/s19/s19-01-today-usage.jpg) |
| S19-02 | S19 / FP-39 (FP-42) | 寫入 1/5 測試資料（羽球場：A 前日 22:00 進、1/5 09:00 出；B 08:00 進、10:00 出；C 09:00 進、次日 00:00 出），查詢 `2026-01-05` | 1/5 羽球場進場人次 = 2、最高同時在場人數 = 2（09:00 同秒進出交接不可誤算為 3） | 查詢 `2026-01-05` 羽球場顯示進場人次 `2`、最高同時在場人數 `2`，同秒交接未產生虛高峰值 | Pass | 彭權毅 / 2026-12-11 | [1/5 跨日與同秒交接統計](evidence/s19/s19-02-03-jan5-usage.jpg) |
| S19-03 | S19 / FP-39 (FP-42) | 寫入羽球場維護區間 `2026-01-04 23:00` ～ `2026-01-05 01:00`，查詢 `2026-01-05` 與無資料日期 `2026-01-01` | `2026-01-05` 羽球場暫停入場總時間 = 60 分；無資料日期所有場地三欄皆顯示 0 | `2026-01-05` 羽球場暫停入場總時間顯示 `60 分`；`2026-01-01` 四個場地皆顯示 `0 / 0 / 0 分` | Pass | 彭權毅 / 2026-12-11 | [1/5 暫停 60 分](evidence/s19/s19-02-03-jan5-usage.jpg)、[無資料日期](evidence/s19/s19-03-empty-date.jpg) |
| S19-04 | S19 / FP-39 (FP-42) | 櫃台查詢未來日期（`2099-01-01`）與無效日期（`2026-02-30`）；學生與未登入身分開啟 `/staff/daily-usage` | 無效與未來日期顯示錯誤訊息；學生回傳 403；未登入導向登入頁（302） | 兩者皆顯示「請選擇今天或過去的有效日期。」；學生存取回傳 403；未登入回傳 302 | Pass | 彭權毅 / 2026-12-11 | [無效日期驗證](evidence/s19/s19-04-invalid-date.jpg) |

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

### FP-22 / FP-36 驗收（2026-12-11）

先更新到 main `080c43d`（含 PR #15），以全新 SQLite 資料庫和獨立 Chrome 工作階段驗收。完整 `npm test` 48/48 通過。

| Test ID | Story | Steps / input | Expected | Actual | Pass/Fail | Tester | Evidence |
| --- | --- | --- | --- | --- | --- | --- | --- |
| S4-AC1 | S4 / FP-22 | staff01 為 student01 在重訓室 check-in，按 Check-out | 人數減 1，記錄離場時間並移除場內名單 | 重訓室 1/30 → 0/30，成功訊息顯示離場時間，場內名單清空 | Pass | 陳建捷（jiejie） / 2026-12-11 | [離場成功](evidence/fp22/s4-ac1-success.jpg) |
| S4-AC2 | S4 / FP-22 | staff02 在離場前開櫃台頁。staff01 完成離場後，用 staff02 的舊頁面再送出 | 重複離場被拒，人數維持 0 | 顯示此筆紀錄已 check-out 或學生不在場內，重訓室仍為 0/30 | Pass | 陳建捷（jiejie） / 2026-12-11 | [重複離場](evidence/fp22/s4-ac2-stale.jpg) |
| S4-AC3 | S4 / FP-22 | 另一瀏覽器工作階段保持首頁開啟。離場後重新啟動伺服器並載入首頁和櫃台 | 離場人數即時更新，資料重啟後保留 | 首頁免重整即顯示 0/30，重啟及重載後仍為 0/30，櫃台名單仍空 | Pass | 陳建捷（jiejie） / 2026-12-11 | [即時更新](evidence/fp22/s4-ac3-live.jpg)、[重啟](evidence/fp22/s4-ac3-restart.jpg) |

| S16-05 | S16 / FP-36 | 重訓室有 2 人，設臨時容量 1，切為維護中，櫃台執行一筆 check-out | 維護中且超過臨時上限時既有學生仍能離場 | 離場成功，顯示離場時間，看板即時由 2/1 變為 1/1 | Pass | 陳建捷（jiejie） / 2026-12-11 | [離場](evidence/fp22/s16-05-closed-checkout.jpg)、[看板](evidence/fp22/s16-05-capacity.jpg) |

## S7 / FP-10 驗收測試紀錄 (FP-52) — 2026-12-11

在 PR #17（`feature/FP-51-waitlist-join` commit `86bc3b5`）本機獨立執行：`npm test` 61/61 全數通過（含 `test/waitlist.test.js` 13 項），並於 Google Chrome 實測 `S7-01`–`S7-06`。

| Test ID | Story | Steps / input | Expected | Actual | Pass/Fail | Tester | Evidence |
| --- | --- | --- | --- | --- | --- | --- | --- |
| S7-01 | S7 / FP-10 (FP-52) | 場地仍有空位（排球場 0/12），學生 `student01` 送出 `POST /waitlist` | 被拒絕並顯示「還有空位，請直接到櫃台 check-in」 | 顯示「排球場還有空位，請直接到櫃台 check-in，不需要候補。」，未新增候補紀錄 | Pass | 彭權毅 / 2026-12-11 | [未滿拒絕候補](evidence/s7/s7-01-not-full.jpg) |
| S7-02 | S7 / FP-10 (FP-52) | 場地已滿（排球場 12/12）但狀態為「維護中」，學生 `student01` 送出 `POST /waitlist` | 被拒絕並顯示「暫停入場，不能加入候補」 | 顯示「排球場目前維護中，暫停入場，不能加入候補。」，未新增候補紀錄 | Pass | 彭權毅 / 2026-12-11 | [維護中拒絕候補](evidence/s7/s7-02-closed.jpg) |
| S7-03 | S7 / FP-10 (FP-52) | 排球場已滿（12/12）且「開放中」，`student01` 與 `student02` 依序點擊「加入候補」；檢視未登入看板 | 依序排第 1 位、第 2 位；所有人的首頁看板顯示「候補 2 人」 | `student01` 顯示「你排第 1 位」、`student02` 顯示「你排第 2 位」；未登入訪客首頁即時顯示「候補 2 人」 | Pass | 彭權毅 / 2026-12-11 | [學生2排第2位](evidence/s7/s7-03-student2-pos2.jpg)、[訪客看板候補2人](evidence/s7/s7-03-guest-count2.jpg) |
| S7-04 | S7 / FP-10 (FP-52) | `student01` 再次對排球場送出 `POST /waitlist` | 被拒絕並顯示「已經在候補名單中」 | 顯示「你已經在排球場的候補名單中。」，候補人數維持 2 人 | Pass | 彭權毅 / 2026-12-11 | [重複候補拒絕](evidence/s7/s7-04-duplicate.jpg) |
| S7-05 | S7 / FP-10 (FP-52) | `student01` 點擊「取消候補」，觀察 `student02` 開啟中的首頁（不重新整理） | `student02` 免重新整理即自動遞補為第 1 位 | `student02` 免重新整理即自動更新為「你排第 1 位」且顯示「候補 1 人」 | Pass | 彭權毅 / 2026-12-11 | [免重整遞補第1位](evidence/s7/s7-05-student2-live-pos1.jpg) |
| S7-06 | S7 / FP-10 (FP-52) | `staff01` 與未登入訪客分別 `POST /waitlist` | 櫃台回傳 `403`；未登入導向 `/login`（302） | `staff01` 回傳 HTTP `403`；未登入訪客回傳 HTTP `302` 並導向 `/login` | Pass | 彭權毅 / 2026-12-11 | `test/waitlist.test.js` + Chrome/HTTP 實測 |

## S8 空位保留給候補第一位 (FP-54) — 2026-12-12

測試案例由作者（陳泓青）新增；Actual、Pass/Fail、Tester、Evidence 由作者以外的成員（彭權毅）於 PR #20（`feature/FP-53-waitlist-holds-po` commit `ccf2561`，`npm test` 90/90 pass，含 `test/holds.test.js` 14/14）實測後填寫。準備：刪除 `data/` 後 `npm start`；一個瀏覽器用 `staff01` / `staff-demo` 開 `/staff`，另一個瀏覽器用學生帳號開首頁。截圖皆包含排球場卡片。

| Test ID | Story | Steps / input | Expected | Actual | Pass/Fail | Tester | Evidence |
| --- | --- | --- | --- | --- | --- | --- | --- |
| S8-01 | S8（AC1） | 1. 櫃台把排球場臨時容量設為 1，幫「示範學生 02」check-in 到排球場<br>2. `student01` 登入首頁，在排球場按「加入候補」<br>3. 櫃台幫「示範學生 02」check-out，學生頁面不要重新整理 | 學生頁面自動出現「排球場的名額保留給你，請在 HH:MM 前到櫃台 check-in」（HH:MM 是 10 分鐘後）；排球場卡片顯示「1 個名額保留給候補中」、「開放中 · 名額保留給候補」 | 免重新整理，學生頁即時出現「排球場的名額保留給你，請在 20:22 前到櫃台 check-in」；排球場卡片顯示「開放中 · 名額保留給候補」、「0 / 1 人」、「1 個名額保留給候補中」 | Pass | 彭權毅 / 2026-12-12 | [免重整保留名額通知](evidence/s8/s8-01-held-live.jpg) |
| S8-02 | S8（AC2） | 接 S8-01，櫃台幫「示範學生 03」check-in 到排球場 | 被拒絕，顯示「排球場的空位保留給候補學生示範學生 01，HH:MM 前未報到才會釋出」；人數不變 | 被拒絕並顯示「排球場的空位保留給候補學生示範學生 01，20:22 前未報到才會釋出（0 / 1 人）」，人數維持 0 | Pass | 彭權毅 / 2026-12-12 | [非保留學生遭拒](evidence/s8/s8-02-other-refused.jpg) |
| S8-03 | S8（AC1） | 接 S8-02，櫃台幫「示範學生 01」check-in 到排球場 | 成功；學生頁面的保留提示自動消失，卡片顯示 1 / 1 人 | 櫃台 check-in 成功；`student01` 首頁的保留提示自動消失，排球場卡片更新為「開放中 · 已滿」、「1 / 1 人」、「候補 0 人」 | Pass | 彭權毅 / 2026-12-12 | [保留學生報到成功](evidence/s8/s8-03-checked-in.jpg) |
| S8-04 | S8（AC3） | 重做 S8-01（`student01` 第 1 位、`student02` 第 2 位候補），check-out 後將 `waitlist_entries.held_until` 調整為已過期（模擬超過 10 分鐘），重載 `student01` 與 `student02` 首頁 | `student01` 看到「排球場保留給你的名額已在 HH:MM 過期，已讓給下一位。」；`student02` 的頁面出現保留提示 | `student01` 顯示「排球場保留給你的名額已在 HH:MM 過期，已讓給下一位。」；`student02` 頁即時出現「排球場的名額保留給你」並於排球場卡片顯示保留中 | Pass | 彭權毅 / 2026-12-12 | [學生1過期通知](evidence/s8/s8-04-student1-expired.jpg)、[學生2遞補保留](evidence/s8/s8-04-student2-held.jpg) |
| S8-05 | S8 + S9 | 重做 S8-01，讓 `student01` 與 `student02` 加入候補後，使 `student01` 當天完成 3 次 check-in／check-out，再為排球場原場內學生 check-out | `student01` 被移出候補並看到「你今天已 check-in 3 次，已移出排球場的候補。」；名額保留給 `student02` | `student01` 被移出候補並顯示「你今天已 check-in 3 次，已移出排球場的候補。」；排球場名額自動保留給 `student02` | Pass | 彭權毅 / 2026-12-12 | [學生1達上限跳過](evidence/s8/s8-05-student1-skipped.jpg)、[學生2取得保留](evidence/s8/s8-05-student2-held.jpg) |

## S9 每日 check-in 上限 (FP-56)

測試案例由作者（梁文智）新增；Actual、Pass/Fail、Tester、Evidence 由作者以外的成員於 `feature/S9-daily-check-in-limit`（`a0aad98`，`npm test` 55/55 pass）實測後填寫。自動測試在 `test/daily-limit.test.js`。

| Test ID | Story | Steps / input | Expected | Actual | Pass/Fail | Tester | Evidence |
| --- | --- | --- | --- | --- | --- | --- | --- |
| S9-01 | S9（AC1） | 1. 刪除 `data/` 後 `npm start`，用 `staff01` / `staff-demo` 登入並打開 `/staff`<br>2. 幫「示範學生 01」check-in 到重訓室，再按 Check-out；重複共 3 次（可換不同場地）<br>3. 第 4 次幫「示範學生 01」check-in | 前 3 次都成功；第 4 次被拒絕，顯示「示範學生 01 今天已 check-in 3 次，已達每日上限 3 次，明天才能再 check-in」；「目前場內」沒有新增，首頁人數不變 | 依序於重訓室、羽球場、桌球室成功完成 3 次 check-in 與 check-out；第 4 次嘗試 check-in 到重訓室時回傳 HTTP 409 並顯示「示範學生 01 今天已 check-in 3 次，已達每日上限 3 次，明天才能再 check-in」，「目前場內（0 人）」無新增，首頁四場地皆維持 0 人 | Pass | 游竣丞 / 2026-12-12 | [第 4 次遭拒截圖](evidence/s9/s9-01-fourth-rejected.png) |
| S9-02 | S9（AC1） | 1. 接 S9-01，幫「示範學生 02」check-in 到重訓室 | 成功（上限是每位學生各自計算） | 成功，顯示「已為 示範學生 02（student02）check-in 到重訓室」，重訓室更新為 `1 / 30 人`、「目前場內（1 人）」新增示範學生 02 | Pass | 游竣丞 / 2026-12-12 | [其他學生正常入場截圖](evidence/s9/s9-02-other-student-ok.png) |
| S9-03 | S9（AC3） | 1. 重新開始（刪除 `data/`）。幫「示範學生 03」check-in、check-out 兩次<br>2. 第 3 次 check-in 後按 Check-out<br>3. 再幫「示範學生 03」check-in | 第 3 步被拒絕並顯示已達每日上限 3 次（check-out 不會退回次數） | 全新空資料庫下「示範學生 03」於重訓室完成 3 次 check-in 與 check-out；第 4 次 check-in 到羽球場回傳 HTTP 409 並顯示「示範學生 03 今天已 check-in 3 次，已達每日上限 3 次，明天才能再 check-in」，「目前場內（0 人）」 | Pass | 游竣丞 / 2026-12-12 | [check-out 不退回次數截圖](evidence/s9/s9-03-checkout-no-refund.png) |
| S9-04 | S9（AC2） | 1. 接 S9-01，停止伺服器，執行<br>`node -e "const {db}=require('./src/db'); db.prepare(\"UPDATE visits SET checked_in_at = datetime(checked_in_at, '-1 day'), checked_out_at = datetime(checked_out_at, '-1 day')\").run()"`<br>把所有紀錄改成昨天，再 `npm start`<br>2. 幫「示範學生 01」check-in | 成功（隔天重新計算）；之後當天仍然最多 3 次 | 將所有 `visits` 紀錄改為前一天並重啟伺服器後，「示範學生 01」成功 check-in 到重訓室（顯示「已為 示範學生 01（student01）check-in 到重訓室」）；接續再完成 2 次 check-in／check-out 達 3 次後，第 4 次嘗試 check-in 再次回傳 HTTP 409 並顯示達每日上限 3 次 | Pass | 游竣丞 / 2026-12-12 | [隔天重置成功入場截圖](evidence/s9/s9-04-next-day-reset.png) |

## S10 / FP-13 驗收測試紀錄 (FP-58) — 2026-12-12

在 PR #22（`codex/FP-57-peak-hours` commit `02b4f5c`）本機獨立執行：`npm test` 50/50 全數通過（含 `test/peak-hours.test.js` 2/2），並於 Google Chrome 實測 `S10-01`–`S10-05`。

| Test ID | Story | Steps / input | Expected | Actual | Pass/Fail | Tester | Evidence |
| --- | --- | --- | --- | --- | --- | --- | --- |
| S10-01 | S10 / FP-13 (FP-58) | 空資料庫下以 staff 開啟 `/staff/peak-hours`；再分別以未登入與學生存取 `/staff/peak-hours` | Staff 看到「目前沒有這個場地的人潮歷史資料。」；未登入導向 `/login`（302）；學生回傳 403 | Staff 顯示「目前沒有這個場地的人潮歷史資料。」；未登入回傳 HTTP 302；學生回傳 HTTP 403 | Pass | 彭權毅 / 2026-12-12 | [空狀態畫面](evidence/s10/s10-01-empty-state.jpg) |
| S10-02 | S10 / FP-13 (FP-58) | 執行 `node scripts/seed-peak-hours.js` 後重載 `/staff/peak-hours`，依序切換 4 個場地 | 4 個場地皆顯示「Demo data · 虛構示範資料」，週一至週日 × 00:00–23:00 共 168 格 | 種子寫入 11,614 筆四週虛構資料；4 個場地皆顯示「Demo data · 虛構示範資料」且各自包含完整 168 格 | Pass | 彭權毅 / 2026-12-12 | [重訓室尖峰人潮圖](evidence/s10/s10-02-seeded-weights.jpg) |
| S10-03 | S10 / FP-13 (FP-58) | 執行 `node --test test/peak-hours.test.js` | 固定案例（週一 17:30–18:30 一人、下週一 18:00–19:00 一人）17:00 平均 0.25、18:00 平均 0.75、19:00 為 0，測試全數通過 | `test/peak-hours.test.js` 2/2 通過（`pass 2, fail 0`），完整 `npm test` 50/50 通過 | Pass | 彭權毅 / 2026-12-12 | `node --test test/peak-hours.test.js` |
| S10-04 | S10 / FP-13 (FP-58) | 同日再次執行 `node scripts/seed-peak-hours.js`，比對圖表數值與即時場地人數/visits | 重複執行具冪等性（數值一致），不影響公開看板人數與真實 `visits` | 再次執行仍為 11,614 筆且圖表數值完全一致；`venues.current_count` 維持 `[0,0,0,0]`、`visits` 為 0 | Pass | 彭權毅 / 2026-12-12 | `scripts/seed-peak-hours.js` 重複執行實測 |
| S10-05 | S10 / FP-13 (FP-58) | 以 375px 手機寬度開啟 `/staff/peak-hours?venue=1` | 場地選單與查看按鈕可操作，表格區域可水平捲動，整頁無水平溢出 | 375px 寬度下 `documentElement.scrollWidth <= innerWidth`（無整頁溢出），表格容器可水平捲動且選單可操作 | Pass | 彭權毅 / 2026-12-12 | [375px 手機畫面](evidence/s10/s10-05-mobile.jpg) |

## S25 / FP-90 驗收測試紀錄 (FP-93) — 2026-12-12

在 Draft PR #27（`feature/FP-90-venue-change-log` commit `f84f39d`）本機獨立執行：`npm test` 50/50 通過（含 `test/venue-logs.test.js`），並於 Google Chrome 實測。

| Test ID | Story | Steps / input | Expected | Actual | Pass/Fail | Tester | Evidence |
| --- | --- | --- | --- | --- | --- | --- | --- |
| S25-01 | S25 / FP-90 (FP-93) | 未登入與學生存取 `/staff/venue-logs`；Staff 修改開放狀態與臨時容量後檢視 `/staff` 與 `/staff/venue-logs`，並執行 `test/venue-logs.test.js` | 未登入 302、學生 403；紀錄含台灣時間、場地、設定類型、操作前後值與操作人；無效篩選回傳 400 | 未登入回傳 HTTP 302、學生回傳 HTTP 403；`/staff/venue-logs` 完整列出重訓室切「維護中」與羽球場臨時容量 12 變更紀錄；無效篩選回傳 400 由 `test/venue-logs.test.js`（50/50）驗證通過 | Pass | 彭權毅 / 2026-12-12 | [場地設定變更紀錄](evidence/s25/s25-01-venue-logs.jpg) |

## S20 / FP-61 驗收測試紀錄 (FP-62, FP-71, FP-83, FP-89) — 2026-12-12

在 PR #21（`codex/FP-61-dashboard-ui` commit `6465516`）本機獨立執行：`npm test` 52/52 全數通過（含 `dashboard-offline.test.js` 與跑馬燈連動測試），並於 Google Chrome 實測桌機（1280px）與手機（375px）畫面。

| Test ID | Story | Steps / input | Expected | Actual | Pass/Fail | Tester | Evidence |
| --- | --- | --- | --- | --- | --- | --- | --- |
| S20-01 | S20 / FP-61 (FP-62) | 開啟首頁檢查「崇越館開放時段」位置、預設收合與展開切換，並以 375px 寬度檢查溢出 | 僅出現在羽球場卡片內且預設收合，點擊可展開/收合，桌機與手機皆無水平溢出 | 僅羽球場卡片含 `<details>`，初始 `open=false`、點擊後展開；1280px 與 375px 皆無水平溢出 | Pass | 彭權毅 / 2026-12-12 | [桌機展開與工具列](evidence/s20/s20-01-hours-toolbar-desktop.jpg)、[375px 手機版](evidence/s20/s20-01-mobile.jpg) |
| S20-02 | S20 / FP-61 (FP-62, FP-71) | 依序發布 1 則一般資訊與 1 則緊急休館公告，檢查單則隱藏暫停鍵、多則最新優先、分級標籤與頁碼 | 僅 1 則時暫停鍵隱藏；第 2 則發布後即時優先顯示最新一則，顯示分級標籤「緊急休館」與頁碼 `1 / 2` | 單則時 `#bulletin-pause` 隱藏；發布第 2 則後即時顯示「最新公告 緊急休館 1 / 2 ‹ › ⏸」並優先顯示羽球場緊急休館 | Pass | 彭權毅 / 2026-12-12 | [跑馬燈分級與頁碼](evidence/s20/s20-02-bulletins-levels-pagination.jpg) |
| S20-04 | S20 / FP-61 (FP-62) | 未登入與學生分別存取 `/staff/bulletins` | 未登入導向登入頁（302）；學生回傳 403 | 未登入回傳 HTTP 302；學生回傳 HTTP 403；Staff 正常開啟管理頁 | Pass | 彭權毅 / 2026-12-12 | HTTP / Chrome 實測 |
| S20-06 | S20 / FP-61 (FP-62, FP-71) | 檢視首頁緊湊工具列、綠黃紅圓點圖例、「只看現在可入場的場地」篩選與頁首導覽列 | 工具列與卡片對齊、圖例具綠黃紅圓點、篩選可用；Staff 頁首具櫃台選單抽屜且無水平溢出 | 首頁工具列、圖例與篩選皆正常；Staff 頁首顯示櫃台選單按鈕且無水平溢出 | Pass | 彭權毅 / 2026-12-12 | [Staff 頁首導覽列](evidence/s20/s20-07-staff-header.jpg) |
| S20-08 | S20 / FP-61 (FP-83) | 櫃台在 `/staff` 設定重訓室臨時容量為 15，觀察首頁看板與跑馬燈即時同步 | 首頁看板與跑馬燈即時顯示臨時容量調整，清除後消失 | 設定臨時容量 15 後，首頁看板即時顯示 `1 / 15 人` 並連動跑馬燈；相關自動化測試（含場地公告連動）全數通過 | Pass | 彭權毅 / 2026-12-12 | [臨時容量連動跑馬燈](evidence/s20/s20-08-marquee-capacity-sync.jpg) |
| S20-09 | S20 / FP-61 (FP-89) | 首頁保持開啟並 check-in 1 人（`1 / 15 人`）；停止伺服器模擬斷線；重啟伺服器後點擊 `#reconnect-live`（「重新連線」） | 斷線時保留最後有效人數（`1 / 15 人`），顯示 `#offline-banner` 與 `#stale-data`；重連後恢復「● 即時更新中」且警示橫幅隱藏 | 斷線期間人數維持 `1 / 15 人`、`#offline-banner` 與 `#stale-data` 顯示；重啟後點擊「重新連線」即恢復「● 即時更新中」且橫幅隱藏；`dashboard-offline.test.js` 2/2 通過 | Pass | 彭權毅 / 2026-12-12 | [斷線過期警示橫幅](evidence/s20/s20-09-offline-stale-banner.jpg)、[手動重連恢復即時](evidence/s20/s20-09-reconnected.jpg) |

## S23 / FP-78 驗收測試紀錄 (FP-81) — 2026-12-12

在 Draft PR #25（`feature/FP-78-reopen-favourites` commit `0545d65`）本機獨立執行：`npm test` 51/51 通過（含 `test/reopen-favorites.test.js`），並於 Google Chrome 實測。

| Test ID | Story | Steps / input | Expected | Actual | Pass/Fail | Tester | Evidence |
| --- | --- | --- | --- | --- | --- | --- | --- |
| S23-01 | S23 / FP-78 (FP-81) | 將羽球場切為「維護中」並發布涵蓋目前時間的「場地可能停開」排程，檢視免登入首頁 | 羽球場卡片顯示「預計 HH:MM 恢復開放」，恢復開放或到期後消失 | 羽球場卡片正確顯示「預計 HH:MM 恢復開放」；SSE 同步與到期消失由 `test/reopen-favorites.test.js` 驗證通過 | Pass | 彭權毅 / 2026-12-12 | [預計恢復時間與常用場地置頂](evidence/s23/s23-01-reopen-and-pin.jpg) |
| S23-02 | S23 / FP-78 (FP-81) | 免登入在首頁點擊「排球場」收藏按鈕，檢查卡片順序並按 F5 重新整理 | 排球場移至看板第一位，重新整理後仍保留置頂順序 | 點擊收藏後排球場立即移至第 1 張卡片（`data-venue-id="4"`），重整後仍維持第 1 位 | Pass | 彭權毅 / 2026-12-12 | [預計恢復時間與常用場地置頂](evidence/s23/s23-01-reopen-and-pin.jpg) |

## S13～S16 驗收測試（2026-12-11）

測試版本為 main（`063e36a`）。新複本啟動前無 `data/`。使用 Windows、Node.js 24.24.0 及專案鎖定套件，以 `npm start` 啟動。使用 Playwright 驅動 Google Chrome，訪客、櫃台與學生各用獨立工作階段。另執行 `npm test`，35/35 通過。

| Test ID | Jira / Task | 步驟與輸入 | 預期結果 | 實際結果 | Pass/Fail | 測試者 / 日期 | 截圖 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| S13-01 | FP-33 / T14 | 訪客開啟首頁，記下同步時間並勾選「只看現在可入場的場地」。櫃台將重訓室設為維護中，再恢復開放。 | 維護中的場地從篩選結果消失，恢復開放後重新出現。收到更新時最後同步時間應前進。 | 一開始有 4 張卡片；重訓室維護時剩 3 張，恢復開放後重訓室重新出現。訪客全程未重新整理，最後同步從 22:21:50 更新到 22:21:52。 | Pass | 陳建捷（jiejie） / 2026-12-11 | [s13-all](evidence/s13/s13-all.png)、[s13-filter](evidence/s13/s13-filter.png) |
| S14-01 | FP-34 / T15 | 櫃台在羽球場發布「羽球場 A 區暫停使用」，到期時間設為台北時間 22:23。訪客保持首頁開啟至到期，再重新整理一次。 | 公告出現在羽球場卡片，到期自動消失，重新整理後仍維持隱藏。 | 發布後，已開啟的首頁顯示公告原文。22:23 到期後公告自行消失，重新載入首頁也沒有再次顯示。 | Pass | 陳建捷（jiejie） / 2026-12-11 | [s14-published](evidence/s14/s14-published.png)、[s14-expired](evidence/s14/s14-expired.png) |
| S15-01 | FP-35 / T16 | 櫃台保持專區開啟。student01 在回報頁選桌球室、器材故障，送出「桌球網鬆脫」。查看櫃台通知及明細，再標記已處理。 | 學生看見送出確認；櫃台待處理數增加，能看到該筆回報。處理後待處理數減少。 | 學生看到送出確認。櫃台未重新整理即由 0 變 1 件；明細顯示桌球室、器材故障及「桌球網鬆脫」。標記已處理後返回櫃台為 0 件。 | Pass | 陳建捷（jiejie） / 2026-12-11 | [s15-submitted](evidence/s15/s15-submitted.png)、[s15-pending](evidence/s15/s15-pending.png)、[s15-detail](evidence/s15/s15-detail.png)、[s15-resolved](evidence/s15/s15-resolved.png) |
| S16-01 | FP-36 / T17 | 櫃台讓 student01、student02 進入重訓室，將臨時容量改為 1，再嘗試讓 student03 入場。清空臨時容量並儲存。 | 人數維持 2；超過臨時上限時拒絕新入場，清空後恢復原容量 30。 | 看板即時顯示 2 / 1 人；student03 被拒，顯示重訓室已滿，人數維持 2。清空後看板恢復 2 / 30 人。 | Pass | 陳建捷（jiejie） / 2026-12-11 | [s16-limited](evidence/s16/s16-limited.png)、[s16-rejected](evidence/s16/s16-rejected.png)、[s16-restored](evidence/s16/s16-restored.png) |

FP-22（T8 / S4）待 FP-21 check-out 合併至 main 後執行，本輪未判定 Pass/Fail。

## S22 / FP-72 驗收測試紀錄 (FP-75, FP-77) — 2026-12-12

在 Draft PR #24（`feature/FP-72-staff-stay-and-reports` commit `04ecf78`）本機獨立執行：`npm test` 75/75 通過（含 `test/staff-stay-reports.test.js`），並於 Google Chrome 實測。

| Test ID | Story | Steps / input | Expected | Actual | Pass/Fail | Tester | Evidence |
| --- | --- | --- | --- | --- | --- | --- | --- |
| S22-01 | S22 / FP-72 (FP-75) | 幫 `student01` check-in 並將入場時間調至 150 分鐘前，檢視 `/staff` 在場名單 | 顯示已停留時長（超過 120 分鐘顯示逾時提醒標籤） | `/staff` 顯示「2 小時 30 分」與逾時提醒標籤 | Pass | 彭權毅 / 2026-12-12 | [逾時停留提醒](evidence/s22/s22-01-overstay-alert.jpg) |
| S22-02 | S22 / FP-72 (FP-75) | 檢視 `/staff/reports`，將回報 #1 狀態改為「處理中」並填寫處理備註「已派員檢修臥推椅插銷，預計今日內完成」後儲存 | 卡片顯示狀態「處理中」與已儲存的「目前處理備註」，統計欄「處理中」為 1 | 儲存後回報 #1 卡片顯示「處理中」與「目前處理備註：已派員檢修臥推椅插銷，預計今日內完成」 | Pass | 彭權毅 / 2026-12-12 | [櫃台處理中與備註](evidence/s22/s22-02-staff-reports-triage.jpg) |
| S22-03 | S22 / FP-72 (FP-77) | 以 `student01` 登入開啟 `/reports` 捲動至「我的回報進度」 | 顯示自己送出的回報狀態為「處理中」並列出「櫃台補充說明」 | 學生頁「我的回報進度」即時顯示「臥推椅靠背插銷卡住」、狀態「處理中」與櫃台補充說明「已派員檢修臥推椅插銷，預計今日內完成」 | Pass | 彭權毅 / 2026-12-12 | [學生查看處理中與補充說明](evidence/s22/s22-03-student-progress.jpg) |

## S24 / FP-84 驗收測試紀錄 (FP-87, FP-95) — 2026-12-12

在 Draft PR #26（`feature/FP-84-closing-and-maintenance` commit `b09faa6`）本機獨立執行：`npm test` 51/51 通過（含 `test/closing-maintenance.test.js`），並於 Google Chrome 實測。

| Test ID | Story | Steps / input | Expected | Actual | Pass/Fail | Tester | Evidence |
| --- | --- | --- | --- | --- | --- | --- | --- |
| S24-01 | S24 / FP-84 (FP-87) | 驗證閉館清場（開始閉館清場、逐一確認已離場、全數離場顯示完成）與維修定時降容到期自動恢復 | 閉館清場流程與定時降容/到期自動恢復皆正常，未登入 302、學生 403 | `test/closing-maintenance.test.js` 與完整 `npm test` 51/51 全數通過 | Pass | 彭權毅 / 2026-12-12 | `test/closing-maintenance.test.js` |
| S24-02 | S24 / FP-84 (FP-95) | 開啟 `/staff` 確認整合為 `#venue-status`（「變更場地狀態」）三模式互斥切換（正常開放 / 停止開放 / 維修縮減） | 舊分開區塊已整合為單一互斥三模式控制；切換停止開放自動清除臨時容量，切回正常開放恢復原容量 | `/staff` 顯示 `#venue-status`「變更場地狀態」三模式控制；互斥切換與自動清除由 `test/closing-maintenance.test.js` 與畫面驗證通過 | Pass | 彭權毅 / 2026-12-12 | [整合三模式場地狀態](evidence/s24/s24-01-unified-status.jpg) |

## S24 / FP-84 補測紀錄 (FP-102) — 2026-12-13

在 `main`（commit `9422f69`，已含 PR #26、#36、#39）本機獨立執行：`npm test` 114/114 通過，並於 Google Chrome 實測。

| Test ID | Story | Steps / input | Expected | Actual | Pass/Fail | Tester | Evidence |
| --- | --- | --- | --- | --- | --- | --- | --- |
| S24-03 | S24 / FP-84 (FP-102) | 以 `staff01` 在 `/staff`「變更場地狀態」將羽球場設為停止開放（原因「地板清潔」）後，再改回正常開放並儲存，檢視首頁 | 首頁跑馬燈顯示羽球場已正常開放與可用容量，公告期限為切換時間起 3 天 | 23:06 改回正常開放後，首頁顯示「羽球場已正常開放（可用容量 24 人，公告至 2026-12-16 23:06）」，期限恰為 3 天 | Pass | 陳泓青 / 2026-12-13 | [正常開放跑馬燈](evidence/s24/s24-03-reopen-marquee.jpg) |
| S24-04 | S24 / FP-84 (FP-102) | 開放公告顯示期間，將羽球場切為維修縮減（12 人，「兩面球場維修」）；再改回正常開放後切為停止開放（「賽事場地布置」） | 切為維修縮減或停止開放時，「已正常開放」公告立即清除，只顯示新的降容或暫停公告 | 維修縮減後跑馬燈只剩「羽球場臨時容量調整為 12 人…預計 2026-12-14 01:00 自動恢復」；再次正常開放時公告重新出現，切為停止開放後只剩「羽球場暫停開放：賽事場地布置…」 | Pass | 陳泓青 / 2026-12-13 | [維修縮減清除開放公告](evidence/s24/s24-04-reduced-clears.jpg) |
| S24-05 | S24 / FP-84 (FP-102) | 羽球場再次正常開放後，將資料庫 `venues.reopened_notice_until` 調為 25 秒後（模擬 3 天期滿），首頁保持開啟不重新整理 | 期滿後首頁自動移除開放公告；未登入開啟 `/staff/check` 導向登入、學生回 403，學生送出場地狀態變更回 403 | 23:07:15 仍顯示公告（公告至 23:07），23:07:45 未重新整理即自動移除、公告區隱藏；未登入 302 導向 `/login?next=%2Fstaff%2Fcheck`，學生 GET 與 POST 皆 403 | Pass | 陳泓青 / 2026-12-13 | [期滿自動移除](evidence/s24/s24-05-expired.jpg) |

## S21 / FP-67 驗收測試紀錄 (FP-69) — 2026-12-12

在 PR #23（`codex/FP-67-staff-workflow` commit `2f2e51a`）本機獨立執行：`npm test` 74/74 通過，並於 Google Chrome 實測桌機與 375px 手機畫面。

| Test ID | Story | Steps / input | Expected | Actual | Pass/Fail | Tester | Evidence |
| --- | --- | --- | --- | --- | --- | --- | --- |
| S21-01 | S21 / FP-67 (FP-69) | 執行種子資料後檢視 `/staff/peak-hours` 尖峰摘要前三時段、四週日期區間與 `0` / `—` 圖例 | 熱圖上方顯示前三尖峰時段與四週起訖日期及圖例，與表格數字一致 | 頁面顯示尖峰前三時段摘要、四週資料區間與數值圖例；`test/peak-hours.test.js` 全數通過 | Pass | 彭權毅 / 2026-12-12 | [尖峰摘要與圖例](evidence/s21/s21-01-peak-summary.jpg) |
| S21-03 | S21 / FP-67 (FP-69) | 375px 手機寬度檢視 `/staff/peak-hours` 捲動與固定欄 | 整頁無水平溢出，熱圖內可捲動並固定星期欄名與時段欄 | 375px 無整頁水平溢出，熱圖可獨立捲動且表頭/時段欄清晰可見 | Pass | 彭權毅 / 2026-12-12 | [375px 固定欄熱圖](evidence/s21/s21-03-mobile-sticky.jpg) |
| S21-05 | S21 / FP-67 (FP-69) | 在 `/staff/check`（進出場登記）輸入學號 `00000004` 篩選學生後為 `student04` 辦理重訓室進場、`student02` 辦理羽球場進場，再於「目前場內」依場地篩選「重訓室」 | 輸入 `00000004` 篩選出 `示範學生 04（student04 · 00000004）`；「目前場內」依重訓室篩選後僅顯示重訓室的 `student04` | `/staff/check` 學號搜尋精準篩選出 `student04`；兩位學生分別進場後，選擇「重訓室」篩選僅顯示重訓室的 `student04`（羽球場的 `student02` 已隱藏） | Pass | 彭權毅 / 2026-12-12 | [學號搜尋篩選](evidence/s21/s21-05-student-search.jpg)、[場地篩選目前場內](evidence/s21/s21-05-venue-filter.jpg) |

## S21 / FP-67 補測紀錄 (FP-104) — 2026-12-13

在 `main`（commit `9422f69`，已含 PR #26、#36、#39）本機獨立執行：`npm test` 114/114 通過，並於 Google Chrome 實測。

| Test ID | Story | Steps / input | Expected | Actual | Pass/Fail | Tester | Evidence |
| --- | --- | --- | --- | --- | --- | --- | --- |
| S21-06 | S21 / FP-67 (FP-104) | 以 `staff01` 開啟 `/staff`，按頁首「☰ 櫃台選單」，點選「進出場登記（Check-in / out）」，在 `/staff/check` 為 `student03` 辦理桌球室 Check-in | 拉頁選單有進出場登記項目並開啟 `/staff/check`（選單標示目前頁面）；`/staff` 不再有進出場表單，只保留場地狀態、公告與清場；Check-in 成功並列入目前場內 | 拉頁選單列出「進出場登記（Check-in / out）」，點選後開啟 `/staff/check` 並標示為目前頁面；`/staff` 只有變更場地狀態、場地公告、清場確認與變更紀錄，無 check-in/out 表單；顯示「已為 示範學生 03（student03）check-in 到桌球室」，目前場內 1 人 | Pass | 陳泓青 / 2026-12-13 | [櫃台選單進出場登記](evidence/s21/s21-06-drawer-link.jpg)、[Check-in 成功](evidence/s21/s21-06-check-in.jpg) |
| S21-07 | S21 / FP-67 (FP-104) | 在 `/staff/check`「目前場內」為 `student03` 按 Check-out | 離場成功並留在 `/staff/check`，目前場內清空 | 顯示「已為 示範學生 03（student03）check-out 離開桌球室，離場時間：2026-12-13 23:06:01」，仍在 `/staff/check`，目前場內 0 人 | Pass | 陳泓青 / 2026-12-13 | [Check-out 成功](evidence/s21/s21-07-check-out.jpg) |

## S26 / FP-97 讀卡機作者自測錄影 — 2026-12-12

測試者：游竣丞（作者自測）。[本機 Kiosk 讀卡錄影（29 秒）](evidence/s26/s26-kiosk-card-reader.mp4)。

| 時間 | 測試情境 | 觀察結果 |
| --- | --- | --- |
| 00:00–00:09 | 在本機 `/kiosk` 用讀卡機現場綁定卡片 | 頁面帶入卡片資訊，並確認已為示範學生 03 綁定卡片。 |
| 00:10–00:16 | 已在重訓室的學生改選羽球場後刷卡 | 頁面拒絕再次進場，提示先辦理離場。 |
| 00:17–00:29 | 切換到離場登記並刷卡 | 頁面自動辨識原場地，顯示重訓室 Check-out 完成。 |

錄影使用 `localhost:3000`。PR #40 的 S26-HW-01～05 仍待在 Render HTTPS 網站搭配 Windows 本機連接器實測，包含連線配對及刷卡事件的驗收。

## 重測紀錄 (Retests)

| Test ID | 修正內容 / PR | 重測結果 | 測試者 | 日期 |
| --- | --- | --- | --- | --- |
|  |  |  |  |  |

## PR #13 審查補測（2026-12-11）

測試者為陳建捷（jiejie）。先更新至 main `b970843`，以全新的 SQLite 檔案啟動伺服器，使用 Playwright 驅動 Chrome。各列使用獨立截圖。涉及權限與伺服器輸入驗證的案例，使用瀏覽器在相應身分下提交表單。

| 案例 | Jira | 步驟 | 預期 | 實際 | 結果 | 測試者 / 日期 | 證據 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| S13-02 | FP-33 | 在測試資料庫將開放中的排球場設為標準容量 12/12，開首頁並勾選只看可入場 | 滿額場地被隱藏 | 排球場由顯示「開放中 · 已滿」變為隱藏，剩 3 個場地 | Pass | 陳建捷（jiejie） / 2026-12-11 | [滿額](evidence/pr13/s13-02-full.jpg)、[篩選](evidence/pr13/s13-02-filtered.jpg) |
| S13-03 | FP-33 | 保持排球場滿額，將另外三場設為維護中，再按「查看全部」 | 出現空狀態說明和按鈕，可恢復全部卡片 | 顯示「目前沒有可入場的場地。查看全部可確認額滿或暫停開放的原因。」按鈕恢復 4 張卡片 | Pass | 陳建捷（jiejie） / 2026-12-11 | [空狀態](evidence/pr13/s13-03-empty.jpg)、[查看全部](evidence/pr13/s13-03-show-all.jpg) |
| S13-04 | FP-33 | 看板即時連線後停止本機伺服器 | 顯示資料可能已過期，同步時間保留 | 進入重新連線狀態，顯示「資料可能已過期」，最後同步維持 22:56:46 | Pass | 陳建捷（jiejie） / 2026-12-11 | [連線](evidence/pr13/s13-04-live.jpg)、[斷線](evidence/pr13/s13-04-stale.jpg) |
| S14-02 | FP-34 | 學生與訪客各向 `POST /staff/venues/2/announcement` 提交有效的羽球場公告 | 學生 403，訪客轉到登入 | 學生 HTTP 403，訪客 HTTP 302 後到登入頁 | Pass | 陳建捷（jiejie） / 2026-12-11 | [學生](evidence/pr13/s14-02-student.jpg)、[訪客](evidence/pr13/s14-02-guest.jpg) |
| S14-03 | FP-34 | 櫃台發布羽球場 A 區公告，更新為「羽球場 B 區已開放」，再撤下 | 已開啟的首頁更新文字並移除撤下的公告 | 看板即時顯示 B 區新文案，撤下後立即隱藏 | Pass | 陳建捷（jiejie） / 2026-12-11 | [更新](evidence/pr13/s14-03-updated.jpg)、[撤下](evidence/pr13/s14-03-withdrawn.jpg) |
| S14-04 | FP-34 | 櫃台填入有效公告及過去日期 2020-01-01 12:00 | 拒絕並提示須為未來時間 | HTTP 400，提示輸入未來的到期時間 | Pass | 陳建捷（jiejie） / 2026-12-11 | [過期輸入](evidence/pr13/s14-04-past.jpg) |
| S15-02 | FP-35 | 學生與訪客各開啟 `/staff/reports` | 學生 403，訪客轉到登入 | 學生 HTTP 403，訪客 HTTP 302 後到登入頁 | Pass | 陳建捷（jiejie） / 2026-12-11 | [學生](evidence/pr13/s15-02-student.jpg)、[訪客](evidence/pr13/s15-02-guest.jpg) |
| S16-02 | FP-36 | 學生向 `POST /staff/venues/1/capacity` 提交重訓室臨時容量 1 | HTTP 403 | HTTP 403 並顯示沒有權限 | Pass | 陳建捷（jiejie） / 2026-12-11 | [學生](evidence/pr13/s16-02-student.jpg) |
| S16-03 | FP-36 | 櫃台提交重訓室臨時容量 31，原容量 30 | HTTP 400，提示原容量限制 | HTTP 400，顯示「臨時容量須為 1 到原容量之間的整數」 | Pass | 陳建捷（jiejie） / 2026-12-11 | [容量驗證](evidence/pr13/s16-03-above-limit.jpg) |
| S16-04 | FP-36 | 重訓室有 1 人時設臨時容量 1，勾選只看可入場 | 達臨時上限的開放場地被隱藏 | 未篩選時為 1/1，勾選後重訓室消失 | Pass | 陳建捷（jiejie） / 2026-12-11 | [達臨時上限](evidence/pr13/s16-04-at-limit.jpg)、[篩選](evidence/pr13/s16-04-filtered.jpg) |

S16 離場情境已在 FP-22／FP-36 的 S16-05 補測通過，見 [PR #16](https://github.com/isoroku41226971/NTPU_FitPulse_Team03/pull/16)。
## S27 / FP-105 驗收測試紀錄 (FP-107) — 2026-12-14

在 `main`（commit `ef3050e`，已含 PR #42）本機執行，Google Chrome 開首頁（訪客，後登入 student02），另一個瀏覽器以 `staff01` 操作櫃台。#42 由陳泓青撰寫，本紀錄為作者自測。

| Test ID | Story | Steps / input | Expected | Actual | Pass/Fail | Tester | Evidence |
| --- | --- | --- | --- | --- | --- | --- | --- |
| S27-01 | S27 / FP-105 (FP-107) | 開啟 `/`，點右上角「English」 | 標題、場地卡片、圖例、即時狀態皆為英文，右上角改為「中文」 | 顯示「Venue occupancy」、4 張卡片為 Weight Room 等英文名稱與「Open · Entry open」、圖例「Under 60%」等；右上角為「中文」 | Pass | 陳泓青（作者自測）/ 2026-12-14 | [英文首頁](evidence/s27/s27-01-english-dashboard.jpg) |
| S27-02 | S27 / FP-105 (FP-107) | 英文首頁保持開啟不重新整理；另一個瀏覽器以 `staff01` 將重訓室設為維護停開（「器材保養」，至 12/15 08:00），羽球場縮減為 12 人（「兩面球場維修」） | 英文首頁即時出現英文停開卡片、縮減容量提示與公告 | 未重新整理（頁面載入於 22:45:56，修改於 22:46）即顯示「Closed for maintenance」、「Capacity reduced to 12 (兩面球場維修) · back to normal at 2026-12-15 08:00」與公告「Weight Room is under maintenance, no entry: 器材保養 …」；員工輸入的原因維持原文 | Pass | 陳泓青（作者自測）/ 2026-12-14 | [即時更新](evidence/s27/s27-02-live-closure.jpg) |
| S27-03 | S27 / FP-105 (FP-107) | 桌球室暫時縮減為 1 人並由櫃台為 student01 進場使其客滿；英文狀態下以 student02 登入，加入桌球室候補後再取消 | 加入、順位與取消訊息皆為英文 | 顯示「You joined the Table Tennis Room waitlist…」、卡片「You are number 1 in the queue」與「Leave waitlist」；取消後顯示「You left the Table Tennis Room waitlist.」 | Pass | 陳泓青（作者自測）/ 2026-12-14 | [加入候補](evidence/s27/s27-03-waitlist-joined.jpg)、[候補順位](evidence/s27/s27-03-waitlist-queue.jpg)、[取消候補](evidence/s27/s27-03-waitlist-left.jpg) |
| S27-04 | S27 / FP-105 (FP-107) | 點「中文」切回；以 `staff01` 開 `/staff?lang=en` | 首頁全部回到中文；櫃台頁面維持中文（S27 範圍） | 首頁回到「各場地人數看板」、「維護停開」、「已取消桌球室的候補。」；`/staff?lang=en` 仍為 `zh-Hant`「櫃台專區」且無切換連結 | Pass | 陳泓青（作者自測）/ 2026-12-14 | [切回中文](evidence/s27/s27-04-back-to-chinese.jpg) |

## S28 / FP-108 驗收測試紀錄 (FP-111) — 2026-12-14

在 `feature/FP-110-english-kiosk`（commit `1aa62ef`，含 PR #43 FP-109、PR #40 分支與 PR #44 FP-110）本機執行，Google Chrome。#43、#44 由陳泓青撰寫，本紀錄為作者自測。

| Test ID | Story | Steps / input | Expected | Actual | Pass/Fail | Tester | Evidence |
| --- | --- | --- | --- | --- | --- | --- | --- |
| S28-01 | S28 / FP-108 (FP-111) | 以 `staff01` 登入並切換 English，開啟「☰ Front-desk menu」7 個頁面 | 每頁標題、選單與內容皆為英文 | 7 頁皆為 `lang="en"`，標題依序為 Front desk、Check-in / check-out、Venue issue reports、Homepage notices、Daily venue usage、Peak hours、Venue setting changes；剩下的中文只有帳號名稱（櫃台人員 01、示範學生 01…）與「中文」切換連結 | Pass | 陳泓青（作者自測）/ 2026-12-14 | [櫃台選單](evidence/s28/s28-01-staff-menu.jpg) |
| S28-02 | S28 / FP-108 (FP-111) | 先將排球場設為維護停開；在進出場頁為 student01 進場重訓室、再進場羽球場、為 student02 進場排球場，最後為 student01 離場 | 成功與錯誤訊息皆為英文 | 「Checked in 示範學生 01 (student01) to Weight Room.」、「示範學生 01 is already in Weight Room; check them out before checking in again.」、「Volleyball Court is under maintenance; no entry (地板整修).」、「Checked out 示範學生 01 (student01) from Weight Room at 2026-12-14 22:48:50.」 | Pass | 陳泓青（作者自測）/ 2026-12-14 | [進場](evidence/s28/s28-02-check-in.jpg)、[已在場內](evidence/s28/s28-02-already-inside.jpg)、[停開場地](evidence/s28/s28-02-closed-venue.jpg)、[離場](evidence/s28/s28-02-check-out.jpg) |
| S28-03 | S28 / FP-108 (FP-111) | 將羽球場縮減為 12 人，開啟「Venue setting changes」 | 紀錄的場地、設定類型、前後值為英文（資料庫仍存中文） | 兩筆紀錄：Badminton Courts / Temporary capacity / Normal capacity 24 → Temporary capacity 12 兩面球場維修；Volleyball Court / Opening status / Open → Under maintenance 地板整修；操作人「櫃台人員 01 (staff01)」 | Pass | 陳泓青（作者自測）/ 2026-12-14 | [設定變更紀錄](evidence/s28/s28-03-venue-logs.jpg) |
| S28-04 | S28 / FP-108 (FP-111) | 以 student02 登入（English），開啟學生選單、「Report a venue issue」送出一筆回報（重訓室、器材故障）、開啟「Link student ID card」 | 選單、兩個頁面與送出訊息皆為英文 | 兩個頁面為英文，送出後顯示「Report sent. The front desk is notified.」；但學生選單兩個連結仍顯示「Report a venue problem (Chinese)」「Link student ID card (Chinese)」，為 FP-105 時留下的標籤（`src/i18n.js`），與頁面已有英文不符 | Fail | 陳泓青（作者自測）/ 2026-12-14 | [學生選單](evidence/s28/s28-04-student-menu.jpg)、[回報送出](evidence/s28/s28-04-report-sent.jpg)、[綁卡頁](evidence/s28/s28-04-card.jpg) |
| S28-05 | S28 / FP-108 (FP-110) | 以 `kiosk01` 登入（English）；Check-in 區帳號模式，桌球室，student03；再於 Check-out 區以帳號離場 | 登記站與結果卡片皆為英文 | 「Student self-service kiosk」、各區與場地為英文，讀卡機狀態「No local PC/SC reader found…」；進場「✓ Checked in / 示範學生 03 (student03) entered Table Tennis Room」，離場「✓ Checked out / … left Table Tennis Room」 | Pass | 陳泓青（作者自測）/ 2026-12-14 | [登記站](evidence/s28/s28-05-kiosk.jpg)、[進場](evidence/s28/s28-05-kiosk-check-in.jpg)、[離場](evidence/s28/s28-05-kiosk-check-out.jpg) |
| S28-06 | S28 / FP-108 (FP-111) | 在登記站點「中文」 | 回到中文且與改版前相同 | 顯示「學生自助登記站」、「✓ 離場成功 · Check-out」與中文結果 | Pass | 陳泓青（作者自測）/ 2026-12-14 | [切回中文](evidence/s28/s28-06-back-to-chinese.jpg) |

### S28-04 重測（FP-111）— 2026-12-14

S28-04 失敗後修正 `src/i18n.js` 學生選單標籤（PR #43 commit `f96d7a4`，並新增 `test/i18n-staff.test.js` 檢查），合併至 `feature/FP-110-english-kiosk`（commit `e40a506`）後重測；`npm test` 130/130 通過。

| Test ID | Story | Steps / input | Expected | Actual | Pass/Fail | Tester | Evidence |
| --- | --- | --- | --- | --- | --- | --- | --- |
| S28-04R | S28 / FP-108 (FP-111) | 同 S28-04：以 student02 登入（English），開啟學生選單、送出一筆回報、開啟綁卡頁 | 選單兩個連結不再標示「(Chinese)」，頁面與訊息為英文 | 選單顯示「Report a venue issue」「Link student ID card」；送出後顯示「Report sent. The front desk is notified.」；綁卡頁為 `lang="en"`「Link student ID card」 | Pass | 陳泓青（作者自測）/ 2026-12-14 | [學生選單（修正後）](evidence/s28/s28-04r-student-menu.jpg) |
