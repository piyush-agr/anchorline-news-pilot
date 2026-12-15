# Submission checklist

## Before trading starts

- [x] `npm run check:keys` passes: paper address, clean $100,000 graded account, both Gmail checks
- [x] Margin multiplier 1 and shorting off, read back from Alpaca
- [x] Nine jobs listed in `cron.job`
- [x] Latest preflight finished without a problem
- [ ] Round trip passed on the test account
- [ ] One real email from the squad address verified
- [x] Dashboard opens in a private window
- [ ] `npm run go-live` after the round trip passes: sets `DRY_RUN=false` and `TRADING_ENABLED=true`, redeploys and runs the first market check
- [ ] Go-live email received by the squad address

## To hand in

- [ ] Live dashboard address: https://anchorline-news-pilot-theta.vercel.app
- [ ] GitHub address: https://github.com/piyush-agr/anchorline-news-pilot
- [ ] Alpaca paper key pair for the graded account, through the form only
- [ ] The system's email address, through the form. Never share its password.

## After the pilot

- [ ] No positions left on Friday 18 December
- [ ] Final report sent on Saturday 19 December
- [ ] Alpaca, Gemini and Gmail keys deleted once grading is finished
