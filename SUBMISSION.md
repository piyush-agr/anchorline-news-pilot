# Submission checklist

**Status on Wed 16 Dec:** live since Tue 15 Dec, 9:00 pm IST (10:30 am ET), an hour after the US open, after the test trade passed. Two positions open: Oracle (earnings in an SEC filing) and Chipotle (a $1.3 billion buyback in an SEC filing), each with a stop and a target at Alpaca. Portfolio −0.05% against the S&P 500 at −1.00%.

## Before trading starts

- [x] `npm run check:keys` passes: paper address, clean $100,000 graded account, both Gmail checks
- [x] Margin multiplier 1 and shorting off, read back from Alpaca
- [x] Nine jobs listed in `cron.job`
- [x] Latest preflight finished without a problem
- [x] Round trip passed on the test account (one KO share bought with stop and target, sold, nothing left; Tue 15 Dec, 8:25 pm IST)
- [ ] One real email from the squad address verified. None has arrived yet; one newsletter from another sender was logged and left unopened, as designed
- [x] Dashboard opens in a private window
- [x] `npm run go-live` after the round trip passes: sets `DRY_RUN=false` and `TRADING_ENABLED=true`, redeploys and runs the first market check
- [x] Go-live email sent to the squad address (Tue 15 Dec, 9:00 pm IST)

## To hand in

- [ ] Live dashboard address: https://anchorline-news-pilot-theta.vercel.app
- [ ] GitHub address: https://github.com/piyush-agr/anchorline-news-pilot
- [ ] Alpaca paper key pair for the graded account, through the form only
- [ ] The system's email address, through the form. Never share its password.

## After the pilot

- [ ] No positions left on Friday 18 December
- [ ] Final report sent on Saturday 19 December
- [ ] Alpaca, Gemini and Gmail keys deleted once grading is finished
