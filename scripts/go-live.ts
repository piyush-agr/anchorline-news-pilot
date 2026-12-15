// Switches the graded account from dry run to trading: sets the two switches in Vercel, redeploys,
// and runs one market check so the pilot starts at once. Prints names and results only, never values.
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { alpaca } from "@/adapters/alpaca";

const PAPER = "https://paper-api.alpaca.markets";
if (!process.env.ALPACA_BASE_URL?.trim().startsWith(PAPER)) throw new Error("ALPACA_BASE_URL is not the paper address. Refusing to go live.");
const broker = alpaca();
const [clock, account, positions] = await Promise.all([broker.clock(), broker.account(), broker.positions()]);
if (!clock.is_open) throw new Error("The US market is closed. Run this after 8:00 pm India time on a trading day.");
if (positions.length) throw new Error("The graded account already holds positions. It must contain only pilot trades.");
console.log(`Graded account: ${account.status}, equity $${account.equity}, no positions`);

for (const [name, value] of [["DRY_RUN", "false"], ["TRADING_ENABLED", "true"]] as const) {
  const r = spawnSync("vercel", ["env", "add", name, "production", "--force"], { input: value, encoding: "utf8" });
  if (r.status !== 0) throw new Error(`Vercel did not accept ${name}`);
  console.log(`Vercel: ${name}=${value}`);
}
const text = readFileSync(".env.local", "utf8").replace(/^DRY_RUN=.*$/m, "DRY_RUN=false").replace(/^TRADING_ENABLED=.*$/m, "TRADING_ENABLED=true");
writeFileSync(".env.local", text, { mode: 0o600 });

console.log("Deploying...");
// Vercel occasionally answers "Not authorized" once; a second try has always worked.
let deploy = spawnSync("vercel", ["deploy", "--prod", "--yes"], { encoding: "utf8" });
for (let n = 0; n < 2 && (deploy.status !== 0 || !/ready\. Production URL/.test(deploy.stdout + deploy.stderr)); n++) {
  console.log("Deployment did not confirm, trying again");
  deploy = spawnSync("vercel", ["deploy", "--prod", "--yes"], { encoding: "utf8" });
}
if (deploy.status !== 0 || !/ready\. Production URL/.test(deploy.stdout + deploy.stderr)) {
  throw new Error(`The deployment failed. The switches are set in Vercel, so run "vercel deploy --prod" to finish.\n${(deploy.stdout + deploy.stderr).slice(-1500)}`);
}
console.log("Deployed");

const base = process.env.APP_BASE_URL!.trim().replace(/\/$/, "");
const res = await fetch(`${base}/api/jobs/cycle?wait`, {
  method: "POST", headers: { "x-cron-secret": process.env.CRON_SECRET!.trim() }, signal: AbortSignal.timeout(320_000),
});
console.log("First market check:", res.status, JSON.stringify(await res.json().catch(() => null), null, 2));
console.log(`\nThe pilot is live. Dashboard: ${base}/karthik`);
console.log("To stop trading and sell everything: npm run stop");
