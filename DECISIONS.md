# Decisions

Each entry gives the choice, the reason and what it costs.

## Trading

**Official sources first.** A filing or release is the company speaking, so a figure in it can be checked. An ordinary article needs confidence of 92 to reach the score bar. When one breaks a story, the system looks for the company's own filing or release and uses that instead. A release counts only if the company itself issued it, because suppliers often announce deals that name a bigger customer. Cost: some real stories are missed.

**Nine types of good news, fixed in code.** They are events with a clear reason for a price to rise. Analyst upgrades start at 0.8 because they are opinions. Lawsuits, forecast cuts and share issues never lead to a purchase. Cost: unusual good news is ignored.

**The model reads; code decides.** Gemini returns a type, a confidence and a quoted sentence. Scoring, sizing and limits are plain code with tests, so a strange answer or an instruction hidden in an article cannot place an order.

**One gate for every order.** Purchases, sales and protective orders pass through one function. Purchases face every limit. Sales are allowed even during a pause, because stopping a sale adds risk.

**Positions of 9.5%, not 10%.** A small rise would otherwise breach the cap at once. Less trusted sources get smaller positions. A holding that grows past 10% is trimmed.

**Stops and targets live at Alpaca.** They work even if our system is down. Alpaca switches them on only after a purchase fills completely, so a part-filled purchase is cut off after five minutes and protected with a new pair of orders.

**Three-day limit.** The effect of news fades quickly, and the pilot needs 20 completed trades in four days. Cost: winners are sometimes sold early.

**More, smaller positions when behind.** Shrinking positions comes before lowering the score bar, since it adds trades without accepting weaker news. The bar never drops below 45. The pace manager cannot loosen a limit Karthik has set.

**Win means beating the S&P 500.** A stock that rose 1% on a day the market rose 2% did not benefit from its news. Each source starts with the weight of four trades, so one result cannot swing it.

## Running it

**Scheduling in the database.** Vercel's free plan runs cron jobs once a day, so Supabase calls a protected address every five minutes. The route answers at once and works in the background, because the caller does not wait.

**A lock with an expiry.** Database advisory locks belong to a connection, and calls through the Supabase API may each use a different one. A lock row that expires after 320 seconds cannot get stuck. Unique order IDs at Alpaca are the second guard against buying twice.

**Dry run by default.** Orders need both `DRY_RUN=false` and `TRADING_ENABLED=true`. The program refuses to start against any address but Alpaca's paper one.

## Email

**Check the sender in Gmail's own result.** Anyone can type Karthik's name. The system reads the authentication result that Gmail adds on top and ignores any such header lower down, since a sender can forge those.

**Karthik's account is not a blank cheque.** The case has Mr Anand asking for a single-stock bet. A message signed by, or speaking for, someone else is refused, and hard limits hold for everyone. If a request is ambiguous, the stricter reading applies and the reply says so.

**Other people's mail stays private.** The dashboard is public, so it shows only that a message arrived. The address and subject are logged in the database; the content is never opened.

## Dashboard

**Server reads everything.** The browser key can read one table of short activity messages, enough to prompt a refresh. Everything else is blocked by row-level security.

**visx, not a full chart library.** The line has to draw in, change shape between timeframes and carry clickable trades. Small drawing parts allowed that with less code than overriding a finished chart.

**Glass only where things float.** The summary bar, switchers, trade sheet and landing panels are glass. Tables sit on plain white so they stay readable. The bending effect works in Chromium browsers; others get a blur. It turns off for people who ask their device for less transparency.

**Karthik's view opens with risk.** Beside the chart is "Could one bad call hurt us?", each limit with its current value, because that is the question he has to answer.
