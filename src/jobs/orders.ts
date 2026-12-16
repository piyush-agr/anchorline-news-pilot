import { DAILY_PAUSE_PCT, ENTRY_TIMEOUT_MIN, KILL_PCT, NEWS_MAX_AGE_HOURS } from "@/config";
import { AlpacaError, flatten, isActive, wait, type AlpacaOrder } from "@/adapters/alpaca";
import { db, must, note } from "@/adapters/db";
import { adjustments, bracketPrices, overCount, timedExit, trailingStop, type Position } from "@/engine/exits";
import { checkOrder, RETRYABLE, type EntryIntent, type GateResult, type Intent } from "@/engine/gate";
import { exitReason, pairFills, type Fill } from "@/engine/pairing";
import { movePct } from "@/engine/score";
import { sizeShares } from "@/engine/sizing";
import { env } from "@/lib/env";
import { round, usd } from "@/lib/format";
import { et } from "@/lib/time";
import type { Candidate, NewsLink, Trade } from "@/lib/types";
import { isEligible, universe } from "@/lib/universe";
import { gateContext, LIVE, saveState, type Ctx } from "./context";

/** The only function that sends an order. Protective stop and target orders for shares already held come through here too. */
async function submitThroughGate(c: Ctx, intent: Intent, body: Record<string, unknown>): Promise<{ gate: GateResult; order: AlpacaOrder | null }> {
  const gate = checkOrder(intent, gateContext(c, isEligible(intent.symbol)));
  if (!gate.ok || env.dryRun) return { gate, order: null };
  try {
    return { gate, order: await c.broker.submit(body) };
  } catch (e) {
    // After a timeout the order may still have been accepted. Our own order ID tells us.
    if (e instanceof AlpacaError && e.status < 500) throw e;
    await wait(2000);
    const found = flatten(await c.broker.orders({ status: "all", symbol: intent.symbol })).find((o) => o.client_order_id === body.client_order_id);
    if (!found) throw e;
    return { gate, order: found };
  }
}

const setTrade = async (t: Trade, patch: Partial<Trade>) => {
  Object.assign(t, patch);
  await must(db().from("trades").update(patch).eq("id", t.id));
};

async function nextId(t: Trade, what: string): Promise<string> {
  await setTrade(t, { order_seq: t.order_seq + 1 });
  return `${t.code}-${what}-${t.order_seq}`;
}

const num = (s: string | null) => (s === null ? null : Number(s));
const live = (c: Ctx) => c.trades.filter((t) => LIVE.includes(t.status));

async function ordersOf(c: Ctx, t: Trade): Promise<AlpacaOrder[]> {
  const after = new Date(new Date(t.submitted_at).getTime() - 5000).toISOString();
  const orders = flatten(await c.broker.orders({ status: "all", symbol: t.symbol, after }));
  if (orders.length) {
    await must(db().from("orders").upsert(orders.map((o) => ({
      alpaca_id: o.id, trade_id: t.id, client_order_id: o.client_order_id, symbol: o.symbol, side: o.side, type: o.type,
      order_class: o.order_class, status: o.status, qty: num(o.qty), filled_qty: Number(o.filled_qty), filled_avg_price: num(o.filled_avg_price),
      limit_price: num(o.limit_price), stop_price: num(o.stop_price), submitted_at: o.submitted_at, filled_at: o.filled_at, updated_at: new Date().toISOString(),
    }))));
  }
  return orders;
}

const toFills = (orders: AlpacaOrder[]): Fill[] =>
  orders.filter((o) => Number(o.filled_qty) > 0).map((o) => ({
    side: o.side, type: o.type, qty: Number(o.filled_qty), price: Number(o.filled_avg_price), at: o.filled_at ?? o.submitted_at, clientOrderId: o.client_order_id,
  }));

/** Brings our records in line with Alpaca, protects anything unprotected, and closes out finished trades. */
export async function syncTrades(c: Ctx): Promise<void> {
  const waiting = live(c);
  if (!waiting.length) return;
  const quotes = await c.broker.snapshots([...new Set(waiting.map((t) => t.symbol))]);
  for (const t of waiting) {
    try {
      const price = quotes[t.symbol]?.latestTrade?.p;
      if (price && t.status !== "pending") await setTrade(t, { last_price: price, high_water: Math.max(t.high_water ?? 0, price) });
      await syncOne(c, t);
    } catch (e) {
      c.errors.push(`${t.code} ${t.symbol} could not be synced: ${e instanceof Error ? e.message : e}`);
    }
  }
}

async function syncOne(c: Ctx, t: Trade): Promise<void> {
  let orders = await ordersOf(c, t);
  if (t.status === "pending") {
    let entry = orders.find((o) => o.client_order_id === `${t.code}-entry`);
    const ageMin = (Date.now() - new Date(t.submitted_at).getTime()) / 60_000;
    if (!entry) {
      if (ageMin > 2) await setTrade(t, { status: "failed", exit_note: "The order never reached Alpaca" });
      return;
    }
    if (isActive(entry) && (ageMin >= ENTRY_TIMEOUT_MIN || !c.session.isOpen)) {
      await c.broker.cancel(entry.id);
      for (let i = 0; i < 8 && isActive(entry); i++) {
        await wait(1000);
        entry = await c.broker.order(entry.id);
      }
      orders = await ordersOf(c, t);
    }
    if (isActive(entry)) return;
    const filled = Number(entry.filled_qty);
    if (!filled) {
      const why = entry.status === "rejected" ? "Alpaca rejected the order" : `Not filled within ${ENTRY_TIMEOUT_MIN} minutes`;
      await setTrade(t, { status: "not_filled", exit_note: why });
      if (t.candidate_id) await setCandidate(t.candidate_id, { decision: "rejected", rejected_by: "not filled", rejection_reason: why });
      return;
    }
    const price = Number(entry.filled_avg_price);
    const { stop, target } = bracketPrices(price, c.rules);
    await setTrade(t, {
      status: "open", qty: filled, entry_price: price, entry_at: entry.filled_at ?? new Date().toISOString(), stop_price: stop, target_price: target,
      last_price: price, high_water: price, spy_entry: c.spy || null,
    });
    await note("bought", `Bought ${filled} ${t.symbol} at ${usd(price)}`, t.id);
  }

  const { closed } = pairFills(toFills(orders));
  if (closed) return finish(c, t, closed);
  if (c.session.isOpen && t.status === "open") await protect(c, t, orders);
}

async function finish(c: Ctx, t: Trade, closed: NonNullable<ReturnType<typeof pairFills>["closed"]>): Promise<void> {
  const reason = exitReason(t.exit_intent, closed.lastSell, t.trailing);
  const spyExit = (await c.broker.priceAt("SPY", new Date(closed.exitAt)).catch(() => null)) ?? c.spy;
  const spyReturn = t.spy_entry && spyExit ? movePct(t.spy_entry, spyExit) : null;
  await setTrade(t, {
    status: "closed", exit_price: closed.exitPrice, exit_at: closed.exitAt, exit_reason: reason, pnl: closed.pnl, pnl_pct: closed.pnlPct,
    last_price: closed.exitPrice, spy_exit: spyExit || null, spy_return_pct: spyReturn === null ? null : round(spyReturn, 3),
    excess_pct: spyReturn === null ? null : round(closed.pnlPct - spyReturn, 3),
  });
  await note("sold", `Sold ${t.symbol} at ${usd(closed.exitPrice)}`, t.id);
}

/** Every open share must have a live stop and target. Moves them when the fill, a trail or a rule change calls for it. */
async function protect(c: Ctx, t: Trade, orders: AlpacaOrder[]): Promise<void> {
  const entry = t.entry_price!;
  const base = bracketPrices(entry, c.rules);
  const stop = trailingStop(entry, t.high_water ?? entry, Math.max(t.stop_price!, base.stop));
  const target = base.target;
  const trailing = t.trailing || stop > base.stop;
  const price = t.last_price ?? entry;
  if (stop !== t.stop_price || target !== t.target_price || trailing !== t.trailing) {
    await setTrade(t, { stop_price: stop, target_price: target, trailing, legs_set: false });
  }
  const sells = orders.filter((o) => o.side === "sell" && isActive(o));
  const stopLeg = sells.find((o) => o.type === "stop");
  const targetLeg = sells.find((o) => o.type === "limit");

  if (price <= stop) return exitTrade(c, t, trailing ? "trail" : "stop", "The price reached the stop");
  if (price >= target) return exitTrade(c, t, "target", "The price reached the target");
  if (env.dryRun) return;

  if (stopLeg && targetLeg && Number(stopLeg.qty) === t.qty - soldOf(orders)) {
    try {
      // Alpaca's order list leaves out legs that were replaced, so our copy is marked here.
      const replaced = (id: string) => must(db().from("orders").update({ status: "replaced", updated_at: new Date().toISOString() }).eq("alpaca_id", id));
      if (Number(stopLeg.stop_price) !== stop) {
        await c.broker.replace(stopLeg.id, { stop_price: String(stop), client_order_id: await nextId(t, "stop") });
        await replaced(stopLeg.id);
      }
      if (Number(targetLeg.limit_price) !== target) {
        await c.broker.replace(targetLeg.id, { limit_price: String(target), client_order_id: await nextId(t, "target") });
        await replaced(targetLeg.id);
      }
      if (!t.legs_set) await setTrade(t, { legs_set: true });
      return;
    } catch (e) {
      if (!(e instanceof AlpacaError)) throw e;
      c.errors.push(`${t.code}: moving the stop was refused, so both orders are being replaced (${e.message})`);
    }
  }
  await cancelSells(c, t.symbol);
  const qty = await c.broker.positionQty(t.symbol);
  if (!qty) return;
  const { gate } = await submitThroughGate(c, { side: "exit", symbol: t.symbol, qty }, {
    symbol: t.symbol, qty: String(qty), side: "sell", type: "limit", time_in_force: "gtc", order_class: "oco",
    take_profit: { limit_price: String(target) }, stop_loss: { stop_price: String(stop) }, client_order_id: await nextId(t, "protect"),
  });
  if (gate.ok) await setTrade(t, { legs_set: true });
}

const soldOf = (orders: AlpacaOrder[]) => pairFills(toFills(orders)).sold;

/** Alpaca refuses a sale while other orders hold the shares, so those are cancelled and confirmed gone first. */
async function cancelSells(c: Ctx, symbol: string): Promise<void> {
  const open = async () => flatten(await c.broker.orders({ status: "open", symbol })).filter((o) => o.side === "sell" && isActive(o));
  for (let i = 0; i < 12; i++) {
    const left = await open();
    if (!left.length) return;
    if (i % 4 === 0) for (const o of left) await c.broker.cancel(o.id);
    await wait(1000);
  }
  throw new Error(`Orders on ${symbol} did not cancel in time. The next cycle will try again.`);
}

export async function exitTrade(c: Ctx, t: Trade, reason: string, why: string, partQty?: number): Promise<void> {
  if (!c.session.isOpen) return;
  if (env.dryRun) {
    c.counts.would_sell = Number(c.counts.would_sell ?? 0) + 1;
    return;
  }
  if (!partQty) await setTrade(t, { status: "closing", exit_intent: reason, exit_note: why });
  await cancelSells(c, t.symbol);
  const held = await c.broker.positionQty(t.symbol);
  const qty = Math.min(partQty ?? held, held);
  if (qty > 0) {
    const { gate, order } = await submitThroughGate(c, { side: "exit", symbol: t.symbol, qty }, {
      symbol: t.symbol, qty: String(qty), side: "sell", type: "market", time_in_force: "day", client_order_id: await nextId(t, partQty ? "trim" : "exit"),
    });
    if (!gate.ok) c.errors.push(`${t.code}: sale blocked. ${gate.reason}`);
    for (let i = 0; order && i < 10; i++) {
      await wait(1000);
      if ((await c.broker.order(order.id)).status === "filled") break;
    }
    if (partQty) {
      await setTrade(t, { exit_note: why, legs_set: false });
      await note("trimmed", `Sold ${qty} ${t.symbol} to stay inside the rules`, t.id);
    }
  }
  const orders = await ordersOf(c, t);
  const { closed } = pairFills(toFills(orders));
  if (closed) await finish(c, t, closed);
  else if (partQty) await protect(c, t, orders);
}

/** Everything that can end or shrink a position, in order of urgency. */
export async function manageExits(c: Ctx): Promise<void> {
  if (!c.session.isOpen) return;
  const sell = async (t: Trade, reason: string, why: string, qty?: number) => {
    try {
      await exitTrade(c, t, reason, why, qty);
    } catch (e) {
      c.errors.push(`${t.code} ${t.symbol} could not be sold: ${e instanceof Error ? e.message : e}`);
    }
  };
  const held = () => c.trades.filter((t) => t.status === "open");

  for (const t of c.trades.filter((x) => x.status === "closing")) await sell(t, t.exit_intent ?? "time", t.exit_note ?? "Finishing an earlier sale");

  const { equity } = c.account;
  if (!c.state.kill_switch && movePct(c.state.start_equity, equity) <= -KILL_PCT) {
    const why = `The portfolio fell to ${usd(equity, 0)}, ${KILL_PCT}% below its starting value`;
    await saveState({ kill_switch: true, kill_reason: why });
    c.state.kill_switch = true;
    c.state.kill_reason = why;
    await note("kill", `${why}. Everything is being sold and trading has stopped.`);
  }
  if (c.state.kill_switch) {
    for (const t of held()) await sell(t, "kill", c.state.kill_reason ?? "Kill switch");
    return;
  }
  if (movePct(c.account.last_equity, equity) <= -DAILY_PAUSE_PCT && c.state.pause_day !== c.session.today) {
    await saveState({ pause_day: c.session.today });
    await note("pause", `Down ${DAILY_PAUSE_PCT}% today. No new positions until tomorrow.`);
  }

  for (const t of held()) {
    const due = timedExit(et(new Date(t.entry_at!)).date, c.now, c.session, c.calendar, c.rules);
    if (due) await sell(t, due, due === "friday_close" ? "The pilot ends today" : due === "time" ? `Held for the longest time allowed, ${c.rules.max_hold_days} trading days` : "Karthik set this time to sell everything");
  }

  const reviews = await must<Candidate[]>(db().from("candidates").select("*").eq("decision", "exit_planned"));
  for (const r of reviews) {
    const t = held().find((x) => x.symbol === r.symbol);
    if (t) await sell(t, "news_exit", r.reason ?? "Bad news on a stock we hold");
    if (!env.dryRun) await setCandidate(r.id, { decision: t ? "exited" : "kept" });
  }

  const positions: Position[] = held().map((t) => ({ tradeId: t.id, symbol: t.symbol, sector: t.sector, qty: 0, price: t.last_price!, score: t.score }));
  const real = await c.broker.positions();
  c.account = await c.broker.account();
  for (const p of positions) p.qty = Number(real.find((r) => r.symbol === p.symbol)?.qty ?? 0);
  const changes = adjustments(positions.filter((p) => p.qty > 0), c.rules, c.account.equity, c.account.cash);
  if (c.emailed.has("max_positions")) changes.push(...overCount(positions, c.rules.max_positions));
  for (const a of changes) {
    const t = held().find((x) => x.id === a.tradeId);
    if (t) await sell(t, a.exitReason, a.why, a.full ? undefined : a.qty);
  }
}

const setCandidate = (id: number, patch: Record<string, unknown>) =>
  must(db().from("candidates").update({ ...patch, updated_at: new Date().toISOString() }).eq("id", id));

/** Takes the day's ideas, best score first, through the gate. */
export async function placeEntries(c: Ctx): Promise<void> {
  if (!c.session.isOpen) return;
  const cutoff = new Date(c.now.getTime() - NEWS_MAX_AGE_HOURS * 3_600_000).toISOString();
  const recent = await must<Candidate[]>(
    db().from("candidates").select("*").eq("kind", "entry").gte("news_published_at", cutoff).or("decision.eq.planned,and(decision.eq.rejected,rejected_by.eq.score)"));
  // A lower bar from the pace manager can bring back ideas that missed it earlier.
  const ideas = recent.filter((r) => r.decision === "planned" || Number(r.score) >= c.limits.minScore).sort((a, b) => Number(b.score) - Number(a.score));
  if (!ideas.length) return;
  const quotes = await c.broker.snapshots([...new Set(ideas.map((i) => i.symbol))]);
  let bought = 0;
  for (const i of ideas) {
    try {
      if (await enter(c, i, quotes[i.symbol])) bought++;
    } catch (e) {
      const why = e instanceof Error ? e.message : String(e);
      c.errors.push(`${i.symbol} could not be bought: ${why}`);
      await setCandidate(i.id, { decision: "rejected", rejected_by: "order refused", rejection_reason: `Alpaca refused the order. ${why}` });
    }
  }
  c.counts[env.dryRun ? "would_buy" : "bought"] = bought;

  // Give the orders a few seconds to fill, so stops are set from the real price straight away.
  const pending = () => c.trades.filter((t) => t.status === "pending");
  for (let n = 0; n < 4 && pending().length; n++) {
    await wait(4000);
    for (const t of pending()) await syncOne(c, t).catch((e) => c.errors.push(`${t.code}: ${e instanceof Error ? e.message : e}`));
  }
}

async function enter(c: Ctx, i: Candidate, q: Awaited<ReturnType<Ctx["broker"]["snapshots"]>>[string] | undefined): Promise<boolean> {
  const last = q?.latestTrade?.p;
  if (!last) {
    await setCandidate(i.id, { rejection_reason: "No current price for this stock" });
    return false;
  }
  // The free price feed covers one exchange, so its ask is only used when it agrees with the last trade.
  const ask = q.latestQuote?.ap ?? 0;
  const ref = ask > 0 && Math.abs(movePct(last, ask)) <= 0.5 ? ask : last;
  const limitPrice = round(ref * 1.003);
  const member = universe.get(i.symbol)!;
  const g = gateContext(c, true);
  const qty = sizeShares({
    equity: g.equity, cash: g.cash, price: limitPrice, trust: Number(i.source_trust), targetPct: c.limits.targetPct,
    maxPositionPct: c.rules.max_position_pct, cashReservePct: c.rules.cash_reserve_pct,
  });
  const intent: EntryIntent = {
    side: "entry", symbol: i.symbol, sector: member.sector, qty, limitPrice, score: Number(i.score), eventType: i.event_type, sourceId: i.source_id!,
    newsUrl: i.news_url ?? "", reason: i.reason ?? "", priceNow: last, priceAtNews: await c.broker.priceAt(i.symbol, new Date(i.news_published_at!)),
  };

  // Checked once before a trade record exists, so rejected ideas never use up a trade number.
  const first = checkOrder(intent, gateContext(c, isEligible(i.symbol)));
  if (!first.ok) {
    const keep = RETRYABLE.has(first.rejectedBy!);
    await setCandidate(i.id, { decision: keep ? "planned" : "rejected", rejected_by: first.rejectedBy, rejection_reason: first.reason, checks: first.checks });
    return false;
  }
  if (env.dryRun) {
    await setCandidate(i.id, { decision: "would_buy", checks: first.checks, rejected_by: null, rejection_reason: `Dry run: would buy ${qty} at up to ${usd(limitPrice)}` });
    return true;
  }

  const links = (await must<{ links: NewsLink[] }[]>(db().from("news_clusters").select("links").eq("id", i.cluster_id!)))[0]?.links ?? [];
  const t = await must<Trade>(db().from("trades").insert({
    candidate_id: i.id, symbol: i.symbol, company: member.name, sector: member.sector, event_type: i.event_type, source_id: i.source_id, reason: i.reason,
    evidence_quote: i.evidence_quote, headline: i.headline, news_url: i.news_url, links, news_published_at: i.news_published_at, confidence: i.confidence,
    score: i.score, horizon_days: i.horizon_days, qty, entry_limit: limitPrice,
  }).select("*").single());
  const { stop, target } = bracketPrices(ref, c.rules);
  try {
    const { gate } = await submitThroughGate(c, intent, {
      symbol: i.symbol, qty: String(qty), side: "buy", type: "limit", limit_price: String(limitPrice), time_in_force: "gtc", order_class: "bracket",
      take_profit: { limit_price: String(target) }, stop_loss: { stop_price: String(stop) }, client_order_id: `${t.code}-entry`,
    });
    if (!gate.ok) throw new Error(gate.reason!);
    await setCandidate(i.id, { decision: "traded", checks: gate.checks, rejected_by: null, rejection_reason: null });
    c.trades.push(t);
    return true;
  } catch (e) {
    await setTrade(t, { status: "failed", exit_note: e instanceof Error ? e.message : String(e) });
    throw e;
  }
}
