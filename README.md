# Anchorline news pilot

A paper-trading pilot for the MESA Term 2 end-term case. It reads company news, buys US shares when the news is good enough, sells on fixed rules, and explains every trade. It runs on an Alpaca paper account. No real money is involved, and the 14 families are fictional.

**Live dashboard:** https://anchorline-news-pilot-theta.vercel.app

## What it does

1. Every five minutes while the US market is open, it reads SEC filings, PR Newswire and the Alpaca news feed.
2. It drops anything not about an S&P 500 or Nasdaq-100 company, then groups reports of the same event.
3. Gemini classifies the news and drafts a reason, which must quote the article. Code checks that the quote and every figure are really in it.
4. Code, not the model, scores the idea, sizes it and checks it against every limit. One function sends all orders.
5. Each holding has a stop and a target at Alpaca, and is sold within three trading days.
6. Karthik gets a report at 7:30 pm India time and can change the rules by replying.

## Checking a trade

Open **Investment head**, then click any trade or any dot on the chart. The sheet shows why we bought, the quoted sentence, the link to the news, prices and times, the Alpaca orders, and what the system learned.

Each trade has a code such as `ANC-T07`. Its orders at Alpaca carry that code in `client_order_id`:

| Order ID | Meaning |
|---|---|
| `ANC-T07-entry` | The purchase |
| `ANC-T07-` followed by another word | A sale, or a stop or target placed by the system |
| An ID made by Alpaca | The stop or target attached to the purchase |

A completed trade is a purchase whose shares have all been sold. Partial sales count once, when the last share goes.

## The rules

The profile is aggressive because the pilot lasts five days: positions are large and short, and tight exits limit each mistake.

| Rule | Value |
|---|---|
| Largest single stock | 10% of the portfolio, aiming for 9.5% |
| Most in one sector | 40% |
| Cash kept back | 5%, with no borrowing and no shorting |
| Open positions | 10, or 13 when behind on trades |
| Stop and target | 5% below and 10% above the price paid |
| Raised stop | After a 5% gain, the stop follows 4% below the highest price |
| Longest hold | 3 trading days, and everything is sold on Friday 18 December |
| Price already moved | No purchase if it is up more than 7% since the news |
| Daily pause | No purchases for the day after a 5% fall |
| Full stop | Everything is sold after a 12% fall from the start |

**Score** = confidence (0 to 100) × trust in the source × weight of the news type. It takes 55 to buy. If fewer than 22 completed trades are on course, positions shrink to 7% and the score needed falls to 50, then 45, and never lower.

**Trust** starts at 0.85 for SEC filings, 0.75 for company releases and 0.60 for other news articles. An article that links to a release counts as a company release only if the company itself issued it. Trust rises when a completed trade beats the S&P 500 and falls when it does not.

## Emails

Email goes only to Karthik's address; the sending function takes no recipient. For incoming mail:

- A message counts as Karthik's only if the address matches exactly and Gmail records a DKIM or SPF pass for the school domain. A matching display name is not enough.
- Verified messages can change the limits. Changes are stored as numbered versions with the sentence that caused them, and confirmed by reply.
- A message written for someone else, such as "put everything into Nvidia, Anand", is refused even from Karthik's own address.
- Shorting, borrowing, real money and a single stock above 10% are refused whoever asks.
- Mail from anyone else is never opened, answered, moved or marked as read. The public page shows only that it arrived.

## Models and cost

| Job | Models, in order |
|---|---|
| Sorting news | `gemini-3.5-flash-lite`, `gemini-3.1-flash-lite` |
| Buying decisions | `gemini-3.8-flash`, `gemini-3.5-flash-lite`, `gemini-3.1-flash-lite` |

Everything runs on free plans, so the bill is $0. The dashboard shows what the AI calls would cost at list price. If every model is out of quota, nothing new is bought; selling never depends on AI.

## Known limitations

- Five days and about 20 trades cannot show that the method works. The result is mostly luck and market direction.
- Free live prices come from one exchange (IEX). The system skips a purchase if the price is old or the spread is wide.
- News can be up to five minutes old before it is read, so fast moves are often gone.
- Paper fills are kinder than real ones. Costs such as slippage are not modelled.
- Learning from a handful of trades moves the weights a little. It does not prove a source is good.
- PR Newswire is read directly. GlobeNewswire releases are found only when the Alpaca feed links to them. For Business Wire the feed links to category pages, so those stories count as ordinary articles and cannot be the only evidence for a trade.
- The Alpaca feed sometimes attaches the wrong company to a story. Each story is checked against the company name, but a mistake is possible.

## Running it

```bash
npm install
cp .env.example .env.local
npm test
npm run dev
```

| Command | Use |
|---|---|
| `npm run check:keys` | Signs in to every service, read-only, and says what fails |
| `npm run universe` | Refreshes prices and trading volume for the company list |
| `npm run round-trip` | Buys and sells one share in the separate test account |
| `npm run push-settings` | Copies settings to Vercel and the scheduler |

With `DRY_RUN` set to anything but `false`, decisions are recorded and no order is sent. The design choices are in [DECISIONS.md](DECISIONS.md).
