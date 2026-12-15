// Waits for the US market to open, runs the one-share round trip on the TEST account, and goes live only if it passed.
// Keep the Mac awake and online until it finishes (the npm script wraps it in caffeinate).
import { spawnSync } from "node:child_process";
import { alpaca, wait } from "@/adapters/alpaca";

const broker = alpaca();
const stamp = () => new Date().toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour: "numeric", minute: "2-digit" });

for (;;) {
  const clock = await broker.clock().catch(() => null);
  if (clock?.is_open) break;
  if (clock && new Date(clock.next_open).getTime() - Date.now() > 20 * 3_600_000) throw new Error("The market does not open in the next 20 hours. Nothing was done.");
  console.log(`${stamp()}: market closed${clock ? `, opens ${new Date(clock.next_open).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })}` : ", could not check"}. Checking again in a minute.`);
  await wait(60_000);
}
// The first minute of trading has wide prices; give it a moment.
console.log(`${stamp()}: market open. Starting the test trade in 2 minutes.`);
await wait(120_000);

const run = (script: string) => spawnSync("npm", ["run", "-s", script], { stdio: "inherit" }).status;
if (run("round-trip") !== 0) {
  console.log("\nThe test trade did not pass, so trading was NOT switched on. Send Claude the output above.");
  process.exit(1);
}
console.log(`\n${stamp()}: test trade passed. Going live.`);
process.exit(run("go-live") ?? 1);
