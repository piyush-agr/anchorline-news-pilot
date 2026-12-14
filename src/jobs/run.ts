import { randomUUID } from "node:crypto";
import { wait } from "@/adapters/alpaca";
import { db, must } from "@/adapters/db";
import { resendFailed } from "@/adapters/mail";
import { loadCtx, type Ctx } from "./context";
import { checkInbox } from "./inbox";
import { closeDay, cycle, exits, preflight, preopen } from "./market";
import { finalReport, reportIfDue } from "./report";

type Counts = Ctx["counts"];

interface Job {
  lock: string;
  /** How long to wait for another job to finish. Frequent jobs skip instead. */
  waitSec: number;
  run: (errors: string[], counts: Counts, started: number) => Promise<void>;
}

const withCtx = (fn: (c: Ctx, started: number) => Promise<void>): Job["run"] => async (errors, counts, started) =>
  fn(await loadCtx(errors, counts), started);

/** Jobs that touch orders share one lock, so two of them can never buy the same stock twice. */
const JOBS = {
  preflight: { lock: "preflight", waitSec: 0, run: withCtx(preflight) },
  preopen: { lock: "trading", waitSec: 60, run: withCtx(preopen) },
  cycle: { lock: "trading", waitSec: 0, run: withCtx(cycle) },
  exits: { lock: "trading", waitSec: 120, run: withCtx(exits) },
  close_day: { lock: "trading", waitSec: 120, run: withCtx(closeDay) },
  report: { lock: "mail", waitSec: 60, run: withCtx(reportIfDue) },
  inbox: {
    lock: "mail", waitSec: 0,
    run: async (errors, counts, started) => {
      await checkInbox(counts, errors);
      counts.resent = await resendFailed();
      // Catches a report time Karthik moved, or a report job that failed.
      await withCtx(reportIfDue)(errors, counts, started);
    },
  },
  final_report: { lock: "mail", waitSec: 60, run: withCtx(finalReport) },
  health: { lock: "health", waitSec: 0, run: async (_e, counts) => { counts.database = "ok"; } },
} satisfies Record<string, Job>;

export type JobName = keyof typeof JOBS;
export const isJob = (s: string): s is JobName => Object.hasOwn(JOBS, s);

// Longer than the 300-second function limit, so a lock never expires under a running job.
const LEASE_SEC = 320;

export async function runJob(name: JobName): Promise<{ status: string; counts: Counts; errors: string[] }> {
  const started = Date.now();
  const job: Job = JOBS[name];
  const holder = randomUUID();
  const errors: string[] = [];
  const counts: Counts = {};
  const { id } = await must<{ id: number }>(db().from("runs").insert({ job: name }).select("id").single());
  const finish = async (status: string) => {
    await must(db().from("runs").update({ finished_at: new Date().toISOString(), status, counts, errors }).eq("id", id));
    return { status, counts, errors };
  };
  try {
    const take = () => must<boolean>(db().rpc("acquire_lock", { p_name: job.lock, p_holder: holder, p_seconds: LEASE_SEC }));
    let got = await take();
    while (!got && Date.now() - started < job.waitSec * 1000) {
      await wait(3000);
      got = await take();
    }
    if (!got) {
      errors.push("Another job was still running, so this run was skipped.");
      return await finish("skipped");
    }
    try {
      await job.run(errors, counts, started);
    } finally {
      await must(db().rpc("release_lock", { p_name: job.lock, p_holder: holder }));
    }
    return await finish("ok");
  } catch (e) {
    errors.push(e instanceof Error ? e.message : String(e));
    return finish("failed");
  }
}
