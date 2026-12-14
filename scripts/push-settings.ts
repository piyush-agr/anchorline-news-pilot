// Copies .env.local to the Vercel project and gives the scheduler its address and secret. Prints names only, never values.
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { db, must } from "@/adapters/db";

const file = ".env.local";
let text = readFileSync(file, "utf8");
for (const name of ["CRON_SECRET", "ADMIN_SECRET"]) {
  if (process.env[name]?.trim()) continue;
  const value = randomBytes(32).toString("hex");
  text = new RegExp(`^${name}=.*$`, "m").test(text) ? text.replace(new RegExp(`^${name}=.*$`, "m"), `${name}=${value}`) : `${text.trimEnd()}\n${name}=${value}\n`;
  process.env[name] = value;
  console.log(`Made a new ${name}`);
}
writeFileSync(file, text, { mode: 0o600 });

const names = readFileSync(".env.example", "utf8").split("\n").map((l) => l.match(/^([A-Z_]+)=/)?.[1]).filter((n): n is string => !!n && !n.startsWith("ALPACA_TEST"));
const missing = names.filter((n) => !process.env[n]?.trim());
if (missing.length) throw new Error(`Fill these in .env.local first: ${missing.join(", ")}`);

for (const name of names) {
  const r = spawnSync("vercel", ["env", "add", name, "production", "--force"], { input: process.env[name]!.trim(), encoding: "utf8" });
  if (r.status !== 0) throw new Error(`Vercel did not accept ${name}. Run "vercel link" in this folder and try again.`);
  console.log(`Vercel: ${name} set`);
}
for (const [name, value] of [["app_base_url", process.env.APP_BASE_URL!.trim().replace(/\/$/, "")], ["cron_secret", process.env.CRON_SECRET!]] as const) {
  await must(db().rpc("set_job_secret", { p_name: name, p_value: value }));
  console.log(`Scheduler: ${name} set`);
}
console.log("\nDone. Settings take effect at the next deployment.");
