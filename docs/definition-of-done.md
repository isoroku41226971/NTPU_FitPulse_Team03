# Definition of Done — NTPU FitPulse (Jira: FP)

一個 Story 必須**全部符合**以下條件才算 Done：

1. 已合併到 `main`，能在整合後的應用程式中運作，GitHub Actions CI 通過。
2. 通過所有驗收條件 (acceptance criteria)，對應的測試案例都已執行，並在 `docs/test-record.md` 記錄實際結果與 Pass。
3. 測試由作者以外的成員執行；PR 經作者以外的成員 approve。
4. Jira Story 附上程式碼連結（PR）與測試證據。
5. 沒有影響預期使用的已知缺陷。

截圖、mock-up 或尚未整合的程式碼都不算完成。

## 從 CampusFix 學到的規則

- **送審前先填測試卡**（PR 範本中的 Test card）。
- **PR 合併、測試紀錄也合併之後**，才能把卡片移到「完成」。

## 流程

`待辦事項` → `進行中` → `送審` → `完成`

- 審查有問題：留言 @ 作者，退回 `進行中`，修好再送審。
- Story 還沒 Done 時發現問題，直接修，不開 Bug。
- Story 已經 Done 之後才發現的缺陷，開「漏洞」(Bug)，連到原 Story，由 PO 排優先順序。
