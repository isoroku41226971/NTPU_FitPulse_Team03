# Product rules — NTPU FitPulse

Agreed by the PO on 2026-12-10. Stories in Jira (key `FP`) refer to these rules in their acceptance criteria.

## Scope

- Headcount comes only from staff check-in / check-out of **fictional demo accounts**. No real sensors, ID cards or university data.
- Out of scope (listed as limitations): NTPU single sign-on, geo-fencing, mobile push notifications.

## Venues (demo data)

| Venue | Capacity |
| --- | --- |
| 重訓室 Weight room | 30 |
| 羽球場 Badminton | 24 |
| 桌球室 Table tennis | 16 |
| 排球場 Volleyball | 12 |

## Accounts (fictional)

- `student01` … `student06` — students
- `staff01`, `staff02` — front-desk staff (two accounts to demonstrate concurrent check-in)

## Check-in / check-out

1. Only staff can check people in or out. Students can view the dashboard and join a waitlist.
2. A student can be inside only one venue at a time.
3. When a venue is at capacity, check-in is rejected with a message suggesting the waitlist.
4. The capacity check runs inside a database transaction, so two staff taking the last place at the same time cannot both succeed. The transaction takes the write lock before reading the count (`BEGIN IMMEDIATE`), so the later check-in waits (up to 5 s) and is then refused as "venue full" instead of failing with a database error. The same applies to a temporary capacity set by staff.
5. Crowd colour: green below 60 %, yellow 60–90 %, red 90 % and above.
6. The headcount is stored in `venues.current_count`. Every check-in adds a row to `visits` and adds 1 to `current_count` in the same transaction (check-out fills `checked_out_at` and subtracts 1), so `current_count` always equals the number of visits with `checked_out_at IS NULL`. The database rejects a count above capacity; that error is reported as "venue full".

## Waitlist and fair use (Sprint 2)

1. A student can join a venue's waitlist only when it is open and full (using the temporary capacity if staff set one), once per venue, and not while already inside that venue. A student may wait for several venues and may leave a waitlist; joining again puts them at the end. When a waiting student is checked in to that venue, their entry ends. The queue order is the order of joining.
2. When a place frees up, it is **held for the first person on the waitlist**, who gets an in-app notification. Nobody else can use a held place. A place frees up on check-out, when staff raise the temporary capacity, or when a closed venue opens again; each free place is held for the next student in line. A student who has reached the daily check-in limit (rule 5) cannot come today, so they leave the queue and the next student gets the place; such a student also cannot join a waitlist. A student who is inside another venue is passed over for this place but keeps their position. Closing the venue puts current holds back to waiting. Cancelling a held place passes it on. Held places count as taken on the dashboard (colour, label and "can enter now"), which shows how many places are held but never for whom.
3. The notified student has 10 minutes to check in at the front desk; after that the hold passes to the next person. If nobody else is waiting, the place becomes free for anyone.
4. Expiry is checked whenever the venue is viewed or changed (no background scheduler), so tests can use a fake clock. "Viewed" includes the dashboard, the staff desk and a student's own waitlist status; a held student's page asks again when the 10 minutes are up.
5. Each student can check in at most **3 times per day**, counted across all venues. A day is the server's local calendar date of `visits.checked_in_at`, so the count starts again at midnight. Every successful check-in uses one; checking out does not give it back, and a rejected check-in uses none.

## Dashboard

- Visible without login: count / capacity, colour and waitlist length for each venue.
- Changes are pushed with Server-Sent Events, so the page updates without refreshing (target: within 1 second).

## Peak-hour chart (Sprint 2)

- A seed script creates four weeks of fictional visit history; the chart shows average headcount by weekday × hour.

## Look and feel

- Build the structure first; the warm colour theme is a separate, last story (buttons keep the CampusFix design).
