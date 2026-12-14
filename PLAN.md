# Anchorline news pilot: plan

Written Mon 14 Dec 2026, 11:30 pm IST. Trading must be live by Tue 15 Dec, 8:00 pm IST.
Source of truth: `anchorline build prompt.md`. This file covers only architecture, order of work, and where the brief needs a change.

## Architecture

```
Supabase pg_cron -> pg_net POST (secret from Vault) -> Vercel route /api/jobs/[job]
                                                         |
     news (EDGAR, PR Newswire, Alpaca) -> dedupe -> pre-filter -> Gemini triage -> Gemini decision
                                                         |
                      score -> order gate (pure code) -> Alpaca paper -> sync fills -> Supabase
                                                         |
                         dashboard (server routes), daily email, inbox reader
```

- Next.js on Vercel Hobby, functions in `iad1`. Supabase free project in `us-east-1`.
- A job route checks the secret, takes the lock, answers 202 at once, then works in the background (300 s limit). pg_net gives up after 2 s by default, so it must not wait for the job.
- Alpaca is the source of truth for orders and positions. The database mirrors it.

## Folders

```
src/config.ts          every limit and threshold
src/engine/            pure code, no network: gate, sizing, exits, trust, pace, pairing, score
src/adapters/          alpaca, gemini, edgar, rss, mail, db
src/jobs/              one file per job: preflight, preopen, cycle, exits, close_day, report, inbox, final_report, health
src/app/api/jobs/      the single job route
src/app/               landing, karthik, family, anand
supabase/migrations/   schema, cron schedule, seed (14 fictional families)
data/universe.json     S&P 500 + Nasdaq-100 with sector and date
tests/                 Vitest
```

## Phases

| Phase | Done when | By (IST) |
|---|---|---|
| 1. Setup | Every service answers a test call; graded account is clean, cash-only, no shorting | Tue 2:00 am |
| 2. Engine | Gate, sizing, exit, trust and pace tests pass; a dry-run cycle finishes on live data | Tue 2:00 pm |
| 3. Emails | Report renders; every inbox trap in section 13 has a passing test | Tue 5:00 pm |
| 4. Dry run, go-live | Round trip on the test account; checklist filled in; **you** switch trading on | Tue 7:00 pm |
| 5. Dashboard data, Karthik view | Every trade opens to its reason and news link | Wed |
| 6. Family and Anand views, glass, motion | All three views on live data | Thu |
| 7. Audit, docs | Section 19 checklist passes; README and DECISIONS done | Thu |

If time runs short, cut in this order: SVG refraction (keep the blur fallback), chart morphing, shared-layout transitions, Anand's day-by-day list. Never cut gate tests, inbox tests or news links.

## Where the brief needs a change

Checked against current docs tonight unless marked otherwise.

1. **Gemini free quota is tight.** Google shows limits only inside AI Studio. Third-party reports say about 20 requests a day on Flash and 500 on Flash-Lite. Fix: triage in batches on `gemini-3.5-flash-lite`; decide on `gemini-3.8-flash`, then `gemini-3.6-flash`, then Flash-Lite as quotas run out. Every call is counted. If all quotas are gone, there are no new entries; exits never depend on AI.
2. **Partly filled entries have no stop.** Alpaca activates bracket legs only once the entry is completely filled. Fix: after 5 minutes cancel the remainder and immediately place a stop and target (OCO) on the shares held.
3. **Free Alpaca quotes cover one exchange (IEX).** Its ask can be stale or wide. Fix: skip an entry if the quote is over 60 s old or the spread is above 0.5%, and record why.
4. **Advisory locks do not hold through the Supabase API**, because each call may use a different connection. Fix: a `job_locks` table with an expiring lease, plus Alpaca's unique `client_order_id` as a second guard against double buying.
5. **Press release feeds.** PR Newswire works. GlobeNewswire returned 403 and Business Wire returned no items. Start with PR Newswire, SEC EDGAR and Alpaca news. EDGAR itself has not been called yet.
6. **Most Alpaca news stories cannot reach the score bar.** At trust 0.60 a story needs confidence 92 to score 55. Fix, within your rules: look for the company's own 8-K or release on the same event, and use that source's trust and link.
7. **Realtime needs a browser key** that `.env.example` lacks. Fix: add the Supabase publishable key, with read access to one narrow `activity` table and nothing else.
8. **Karthik's email may lack the expected DKIM header**, since it comes from the same Google Workspace. Guessing wrong means ignoring him or trusting a fake. Fix: inspect one real message from the squad address before go-live.
9. **Section 3 says never send emails to Gemini; section 13 says send Karthik's.** Following section 13: verified Karthik emails only, body text only.

## Decisions for you

Approving the plan accepts the defaults.

| # | Question | Default |
|---|---|---|
| A | The dashboard is public, and section 13 lists every email you receive, including unrelated school mail. | Publicly show Karthik's emails in full. For others show only "Other sender", the time and "ignored". Sender and subject stay in the database. |
| B | 20 trades is tight: 10 slots held up to 3 days gives about 20 by Friday with no slack. | Pace manager starts after Tuesday's close, not Wednesday's. At 7% size it may hold 13 positions instead of 10. The 10% cap, 5% cash and score floor of 45 stay. |
| C | Test emails. | One connection test to the squad address, as the brief says, after you confirm. The test daily report is a preview page, not an email to your inbox. |

## What only you can do

Paste secrets into `.env.local` and Vercel yourself, not into chat.

1. Alpaca: create two paper accounts (graded at $100,000, and test) and a key pair for each.
2. Gemini: create a key, and tell me the daily limits AI Studio shows for the three models above.
3. Google: create an app password for the school address. If the school blocks it, stop and tell me.
4. Supabase: log in when asked. If the free-project limit blocks a new one, choose which to pause.
5. Squad address: send one ordinary email to your school address (for point 8).
6. Tuesday, about 7:00 pm: run the test-account round trip and set `TRADING_ENABLED=true`. I prepare both; you run them.
