// Runs one scheduled job from this machine. Refuses unless dry run is on, so it can never place an order.
import { isJob, runJob } from "@/jobs/run";
import { env } from "@/lib/env";

const name = process.argv[2] ?? "";
if (!isJob(name)) throw new Error("Name a job, for example: npm run job preflight");
if (!env.dryRun) throw new Error("DRY_RUN is off. This script only runs jobs in dry run.");
console.log(JSON.stringify(await runJob(name), null, 2));
process.exit(0);
