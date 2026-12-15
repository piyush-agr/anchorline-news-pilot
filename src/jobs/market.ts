import { alpaca } from "@/adapters/alpaca";
import { db, must } from "@/adapters/db";
import { ask } from "@/adapters/gemini";
import { checkImap, checkSmtp } from "@/adapters/mail";
import { movePct } from "@/engine/score";
import { eventPrior, learn, mean } from "@/engine/trust";
import { env } from "@/lib/env";
import { round } from "@/lib/format";
import { et } from "@/lib/time";
import type { Candidate, EventPrior, Source } from "@/lib/types";
import { saveState, type Ctx } from "./context";
import { decide, ingest, triage } from "./news";
import { manageExits, placeEntries, syncTrades } from "./orders";
import { goLiveEmail, killEmail } from "./report";
import { z } from "zod";

/** Confirms the account cannot borrow or short, and fixes it if it can. */
export async function assertCashOnly(): Promise<void> {
  const broker = alpaca();
  const good = (c: { max_margin_multiplier: string; no_shorting: boolean }) => String(c.max_margin_multiplier) === "1" && c.no_shorting === true;
  if (good(await broker.configuration())) return;
  await broker.setCashOnly();
  if (!good(await broker.configuration())) throw new Error("Alpaca did not accept the cash-only settings, so trading cannot start");
}

export async function preflight(c: Ctx): Promise<void> {
  await assertCashOnly();
  c.counts.account = "cash only, no shorting";
  c.counts.market = c.session.isTradingDay ? "open today" : "closed today";
  if (c.account.status !== "ACTIVE") c.errors.push(`The Alpaca account status is ${c.account.status}`);
  const checks: [string, () => Promise<unknown>][] = [
    ["Gemini", () => ask({ purpose: "health check", tier: "triage", system: "Reply with ok true.", prompt: "Are you there?", schema: z.object({ ok: z.boolean() }) })],
    ["Sending email", checkSmtp],
    ["Reading email", checkImap],
  ];
  for (const [name, run] of checks) {
    try {
      await run();
      c.counts[name] = "ok";
    } catch (e) {
      c.counts[name] = "failed";
      c.errors.push(`${name} failed: ${e instanceof Error ? e.message : e}`);
    }
  }
}

async function lastNewsCheck(c: Ctx): Promise<Date> {
  const rows = await must<{ started_at: string }[]>(
    db().from("runs").select("started_at").in("job", ["cycle", "preopen"]).eq("status", "ok").order("id", { ascending: false }).limit(1));
  const prevClose = [...c.calendar].reverse().find((d) => d.date < c.session.today);
  const fallback = prevClose ? new Date(`${prevClose.date}T${prevClose.close}:00-05:00`) : new Date(c.now.getTime() - 86_400_000);
  // Half an hour of overlap catches stories that were published late. Duplicates are dropped on the way in.
  return rows[0] ? new Date(Math.max(new Date(rows[0].started_at).getTime() - 30 * 60_000, fallback.getTime())) : fallback;
}

const NEWS_BUDGET_MS = 150_000;

async function readNews(c: Ctx, since: Date, started: number): Promise<void> {
  await ingest(c, since);
  await triage(c);
  await decide(c, started + NEWS_BUDGET_MS);
}

export async function snapshot(c: Ctx, isClose = false): Promise<void> {
  if (!c.spy) return;
  await must(db().from("equity_snapshots").insert({ equity: c.account.equity, cash: c.account.cash, last_equity: c.account.last_equity, spy: c.spy, is_close: isClose }));
}

/** The first run with trading switched on marks the start of the pilot. */
async function goLiveIfReady(c: Ctx): Promise<void> {
  if (c.state.go_live_at || env.dryRun || !env.tradingEnabled) return;
  await assertCashOnly();
  const go = c.now.toISOString();
  await saveState({ go_live_at: go, start_equity: c.account.equity, start_spy: c.spy || null });
  Object.assign(c.state, { go_live_at: go, start_equity: c.account.equity, start_spy: c.spy || null });
  // Ideas a dry run would have bought today are still good ideas. Every check runs again before an order is sent.
  await must(db().from("candidates").update({ decision: "planned", rejection_reason: null }).eq("decision", "would_buy").gte("created_at", new Date(c.now.getTime() - 18 * 3_600_000).toISOString()));
  await goLiveEmail(c).catch((e) => c.errors.push(`The go-live email failed and will be sent again: ${e instanceof Error ? e.message : e}`));
}

export async function preopen(c: Ctx, started: number): Promise<void> {
  if (!c.session.isTradingDay) return;
  await goLiveIfReady(c);
  const prevClose = [...c.calendar].reverse().find((d) => d.date < c.session.today)!;
  await readNews(c, new Date(`${prevClose.date}T${prevClose.close}:00-05:00`), started);
}

export async function cycle(c: Ctx, started: number): Promise<void> {
  if (!c.session.isTradingDay) return;
  await goLiveIfReady(c);
  await saveState({ pace_stage: c.pace.stage, pace_note: c.pace.note });

  // Positions first: an exit must never wait for the news or the AI.
  await syncTrades(c);
  await manageExits(c);
  if (c.state.kill_switch) await killEmail(c).catch((e) => c.errors.push(`The kill-switch email failed and will be sent again: ${e instanceof Error ? e.message : e}`));

  const since = await lastNewsCheck(c);
  await readNews(c, since, started);

  if (!c.state.kill_switch) {
    c.account = await c.broker.account();
    await placeEntries(c);
  }
  if (c.session.isOpen) {
    c.account = await c.broker.account();
    await snapshot(c);
    await must(db().from("positions_snapshots").insert({ positions: await c.broker.positions() }));
  }
  if (c.session.isOpen || Number(c.counts.news_new) > 0) await must(db().from("activity").insert({ kind: "cycle", message: "Checked the news and every position" }));
}

export async function exits(c: Ctx): Promise<void> {
  if (!c.session.isOpen) return;
  await syncTrades(c);
  await manageExits(c);
}

export async function closeDay(c: Ctx): Promise<void> {
  if (!c.session.isTradingDay) return;
  await syncTrades(c);
  await snapshot(c, true);
  await must(db().from("candidates").update({ decision: "rejected", rejected_by: "expired", updated_at: new Date().toISOString() })
    .eq("decision", "planned").not("rejection_reason", "is", null).lt("news_published_at", new Date(c.now.getTime() - 12 * 3_600_000).toISOString()));
  await learnFromTrades(c);
  await shadowDay(c);
  await must(db().from("activity").insert({ kind: "close", message: "The trading day was closed and recorded" }));
}

/** A win is a trade that beat the S&P 500 over the same holding period. */
async function learnFromTrades(c: Ctx): Promise<void> {
  const done = c.trades.filter((t) => t.status === "closed" && !t.learned && t.excess_pct !== null);
  for (const t of done) {
    const win = Number(t.excess_pct) > 0;
    const tally = (r: { wins: number; losses: number }) => ({ wins: r.wins + Number(win), losses: r.losses + Number(!win) });
    const src = await must<Source>(db().from("sources").select("*").eq("id", t.source_id).single());
    const was = { alpha: Number(src.alpha), beta: Number(src.beta) };
    const now = learn(was, win);
    const history = [{ kind: "source", key: src.id, before: mean(was), after: mean(now), trade_id: t.id }];
    const ev = await must<EventPrior[]>(db().from("event_priors").select("*").eq("id", t.event_type));
    // The trade is marked first, so a crash part-way can lose one lesson but never count it twice.
    await must(db().from("trades").update({ learned: true }).eq("id", t.id));
    await must(db().from("sources").update({ ...now, ...tally(src) }).eq("id", src.id));
    if (ev[0]) {
      const evWas = { alpha: Number(ev[0].alpha), beta: Number(ev[0].beta) };
      const evNow = learn(evWas, win);
      const start = Number(ev[0].start_prior);
      await must(db().from("event_priors").update({ ...evNow, ...tally(ev[0]) }).eq("id", ev[0].id));
      history.push({ kind: "event", key: ev[0].id, before: eventPrior(start, evWas), after: eventPrior(start, evNow), trade_id: t.id });
    }
    await must(db().from("source_trust_history").insert(history));
  }
  c.counts.learned_from = done.length;
}

/** Mr Anand's way: all the money in the day's top-scored stock, sold at that day's close. A calculation only. */
async function shadowDay(c: Ctx): Promise<void> {
  const day = c.session.today;
  const prior = await must<{ day: string; value: number }[]>(db().from("anand_days").select("day,value").order("day", { ascending: false }).limit(2));
  if (prior.some((p) => p.day === day)) return;
  const value = Number(prior[0]?.value ?? c.state.start_equity);
  const from = new Date(c.now.getTime() - 20 * 3_600_000).toISOString();
  const top = (await must<Candidate[]>(
    db().from("candidates").select("*").eq("kind", "entry").gt("score", 0).neq("rejected_by", "unsupported claim").gte("created_at", from).order("score", { ascending: false }).limit(20)))
    .concat(await must<Candidate[]>(db().from("candidates").select("*").eq("kind", "entry").gt("score", 0).is("rejected_by", null).gte("created_at", from)))
    .filter((x) => et(new Date(x.created_at)).time < "15:30").sort((a, b) => Number(b.score) - Number(a.score))[0];
  if (!top) {
    await must(db().from("anand_days").insert({ day, value }));
    return;
  }
  const open = new Date(`${day}T09:45:00-05:00`);
  const decided = new Date(top.created_at);
  const entry = await c.broker.priceAt(top.symbol, decided > open ? decided : open);
  const close = await c.broker.priceAt(top.symbol, new Date(`${day}T15:59:30-05:00`));
  const ret = entry && close ? movePct(entry, close) : 0;
  await must(db().from("anand_days").insert({
    day, candidate_id: top.id, symbol: top.symbol, entry_price: entry, close_price: close, return_pct: round(ret, 3), value: round(value * (1 + ret / 100)),
  }));
}

