import { NextResponse } from "next/server";
import { z } from "zod";
import { db, must, note } from "@/adapters/db";
import { sendToKarthik } from "@/adapters/mail";
import { env } from "@/lib/env";
import { secretMatches } from "@/lib/secret";

export const runtime = "nodejs";

const body = z.object({ action: z.enum(["stop", "connection_test"]) });

/** Two manual controls: an emergency stop that sells everything, and the one-off connection email. */
export async function POST(req: Request) {
  if (!secretMatches(req.headers.get("x-admin-secret"), env.adminSecret)) return NextResponse.json({ error: "Not allowed" }, { status: 401 });
  const parsed = body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Unknown action" }, { status: 400 });
  if (parsed.data.action === "stop") {
    await must(db().from("config_state").update({ kill_switch: true, kill_reason: "Stopped by hand" }).eq("id", 1));
    await note("kill", "Trading was stopped by hand. Everything is sold at the next check.");
    return NextResponse.json({ done: "Trading stops and every position is sold at the next cycle" });
  }
  const result = await sendToKarthik({
    kind: "connection_test", dedupeKey: "connection-test", subject: "Anchorline pilot: system connected",
    text: "The trading system can send email. This is a one-off test; there is nothing to do.\n\nDaily reports start on the first evening of trading.",
  });
  return NextResponse.json({ done: result });
}
