import { NextResponse } from "next/server";
import { getDashboard } from "@/lib/dashboard";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    return NextResponse.json(await getDashboard(), { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ error: "The records could not be read" }, { status: 503 });
  }
}
