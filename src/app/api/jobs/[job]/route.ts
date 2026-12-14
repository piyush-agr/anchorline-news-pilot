import { after, NextResponse } from "next/server";
import { isJob, runJob } from "@/jobs/run";
import { env } from "@/lib/env";
import { secretMatches } from "@/lib/secret";

export const runtime = "nodejs";
export const maxDuration = 300;

export async function POST(req: Request, { params }: { params: Promise<{ job: string }> }) {
  if (!secretMatches(req.headers.get("x-cron-secret"), env.cronSecret)) return NextResponse.json({ error: "Not allowed" }, { status: 401 });
  const { job } = await params;
  if (!isJob(job)) return NextResponse.json({ error: "No such job" }, { status: 404 });
  // The scheduler only waits a few seconds, so it gets an answer now and the work carries on.
  if (new URL(req.url).searchParams.has("wait")) return NextResponse.json(await runJob(job));
  after(() => runJob(job));
  return NextResponse.json({ started: job }, { status: 202 });
}
