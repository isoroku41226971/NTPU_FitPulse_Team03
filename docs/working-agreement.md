# Working Agreement — NTPU FitPulse (Jira: FP)

> 草稿：以下時間與頻道由 PO 先擬，Sprint 1 開始前由全體成員確認。

## 角色 (Roles)

| 角色 | 成員 |
| --- | --- |
| Product Owner (PO) | 陳泓青 |
| Scrum Master (SM) | 彭權毅 |
| Developers | 全體成員（PO 與 SM 也參與開發） |

## 1. 溝通 (Communication)

- 主要頻道：LINE 群組。與工作有關的決定同步到對應的 Jira 卡片留言。
- **Daily Scrum**：每個工作日在 LINE 以文字進行，每人回答：做了什麼、接下來做什麼、有沒有卡住。由 SM 整理成一則紀錄（進度、下一步、障礙），存到 `docs/daily-scrum.md`。
- 需求或範圍變動一律找 PO，由 PO 更新 Backlog。

## 2. 審查 (Reviews)

- 所有程式碼透過 GitHub Pull Request 合併到 `main`，PR 標題帶 Jira key（例如 `FP-12 Add staff check-in`）。**至少一位作者以外的成員 approve，且 CI 通過才能合併。**
- 審查者要實際看過程式或跑過功能，在 PR 留一句說明（測了什麼）。
- Story 完成後移到「送審」並 @ 審查者；審查者在 2 小時內回應。

## 3. 可工作時間 (Availability)

- Sprint 1：2026-12-10；Sprint 2：2026-12-11。之後撰寫報告。
- 無法工作的時段事先在 LINE 說明。

## 4. 沒做到承諾 (Missed commitments)

- 預期做不完時立即在 LINE 提出，不拖到 Sprint 最後。
- 卡住超過 1 小時：在 Jira 卡片留言並 @ SM，由 SM 協助排除或重新分配。
- 未達 Definition of Done 的 Story 不標 Done，移到下一個 Sprint 或放回 Backlog，並寫上原因。

## 5. 開發規範 (Conventions)

- 分支命名：`feature/FP-xx-short-name`
- commit 訊息：`FP-xx 動詞開頭的說明`
- 可以使用 AI 工具輔助，作者需自行驗證並能解釋；AI 使用情形在期末報告中統一說明。
