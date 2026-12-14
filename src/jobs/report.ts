import { EVENT_LABELS, PACE, PILOT_LAST_DAY, SOURCE_LABELS, type EventType } from "@/config";
import { db, must } from "@/adapters/db";
import { sendToKarthik } from "@/adapters/mail";
import { dayCount } from "@/engine/exits";
import { movePct } from "@/engine/score";
import { mean } from "@/engine/trust";
import { env } from "@/lib/env";
import { pct, plural, signedUsd, usd } from "@/lib/format";
import { clock, et, ist, shortDate, toMinutes } from "@/lib/time";
import type { AiCall, Candidate, EmailIn, RulesRow, Source, Trade } from "@/lib/types";
import { LIVE, type Ctx } from "./context";

export const EXIT_LABELS: Record<string, string> = {
  target: "reached the profit target", stop: "reached the stop loss", trail: "fell back to its raised stop", time: "held for the longest time allowed",
  news_exit: "bad news arrived", kill: "kill switch", friday_close: "end of the pilot", trim: "kept inside the size limit", rule_change: "a rule you changed",
};

const tradeLine = (t: Trade) => {
  const result = t.status === "closed"
    ? ` Sold at ${usd(t.exit_price!)} (${EXIT_LABELS[t.exit_reason ?? ""] ?? t.exit_reason}): ${pct(t.pnl_pct!)}, ${signedUsd(t.pnl!)}${t.spy_return_pct === null ? "" : `. The S&P 500 moved ${pct(t.spy_return_pct)} over the same time`}.` : "";
  return `${t.code} ${t.company ?? t.symbol} (${t.symbol}). Bought ${t.qty} at ${usd(t.entry_price!)}, ${usd(t.qty * t.entry_price!, 0)} in all.${result}
Why: ${t.reason}
News (${SOURCE_LABELS[t.source_id] ?? t.source_id}): ${t.news_url}`;
};

const list = (title: string, lines: string[], empty: string) => `${title}\n${lines.length ? lines.join("\n") : empty}`;

export async function composeReport(c: Ctx): Promise<{ subject: string; text: string }> {
  const prev = await must<{ created_at: string }[]>(db().from("emails_out").select("created_at").eq("kind", "report").eq("status", "sent").order("id", { ascending: false }).limit(1));
  const since = prev[0]?.created_at ?? c.state.go_live_at ?? new Date(c.now.getTime() - 86_400_000).toISOString();
  const [items, candidates, rules, trustMoves, sources, ai, inbox, fed] = await Promise.all([
    must<{ id: number }[]>(db().from("news_items").select("id").gte("created_at", since).neq("status", "context").limit(5000)),
    must<Candidate[]>(db().from("candidates").select("*").eq("kind", "entry").gte("created_at", since).order("score", { ascending: false })),
    must<RulesRow[]>(db().from("rules_versions").select("*").gte("created_at", since).not("email_id", "is", null)),
    must<{ kind: string; key: string; before: number; after: number; trade_id: number }[]>(db().from("source_trust_history").select("*").gte("created_at", since).order("id")),
    must<Source[]>(db().from("sources").select("*")),
    must<AiCall[]>(db().from("ai_calls").select("*").gte("at", since).limit(5000)),
    must<EmailIn[]>(db().from("emails_in").select("*").gte("created_at", since)),
    must<{ headline: string; url: string }[]>(db().from("news_items").select("headline,url").eq("status", "context").gte("published_at", since).limit(3)),
  ]);

  const bought = c.trades.filter((t) => t.entry_at && t.entry_at >= since);
  const sold = c.trades.filter((t) => t.status === "closed" && t.exit_at! >= since);
  const open = c.trades.filter((t) => t.status === "open" || t.status === "closing");
  const completed = c.trades.filter((t) => t.status === "closed").length;
  const total = movePct(c.state.start_equity, c.account.equity);
  const spy = c.state.start_spy && c.spy ? movePct(c.state.start_spy, c.spy) : 0;
  const rejected = candidates.filter((x) => x.decision === "rejected" || (x.decision === "planned" && x.rejection_reason));
  const touched = [...new Map([...sold, ...bought].map((t) => [t.id, t])).values()];
  const day = shortDate(ist(c.now).date);

  const versus = `portfolio ${pct(total)} vs S&P 500 ${pct(spy)}`;
  const counts = touched.length ? `${bought.length} bought, ${sold.length} sold` : "no trades";
  const closest = rejected[0];
  const summary = touched.length
    ? `Since the last report the pilot bought ${plural(bought.length, "stock")} and sold ${sold.length}. The portfolio is worth ${usd(c.account.equity, 0)}, ${pct(total)} since the start, against ${pct(spy)} for the S&P 500.`
    : `No trades since the last report. ${plural(items.length, "news item")} reviewed; ${candidates.length ? "none passed the bar" : "none was a clear company event worth scoring"}.${closest ? ` Closest call: ${closest.symbol}, ${lower(closest.rejection_reason)}.` : ""} The portfolio is worth ${usd(c.account.equity, 0)}, ${pct(total)} since the start, against ${pct(spy)} for the S&P 500.`;

  const strangers = inbox.filter((m) => m.classification === "ignored" && m.asks_for_change).length;
  const bySource = new Map(sources.map((s) => [s.id, s]));
  const cost = ai.reduce((a, x) => a + Number(x.cost_usd), 0);
  const tokens = ai.reduce((a, x) => a + x.tokens_in + x.tokens_out, 0);

  const text = [
    summary,
    list("Trades since the last report", touched.map(tradeLine), "None."),
    list("Open positions", open.map((t) =>
      `${t.symbol}: day ${dayCount(et(new Date(t.entry_at!)).date, c.session.today, c.calendar)} of ${c.rules.max_hold_days}, ${pct(movePct(t.entry_price!, t.last_price ?? t.entry_price!))}. Stop ${usd(t.stop_price!)}, target ${usd(t.target_price!)}.`), "None."),
    `Completed trades\n${completed} of ${PACE.target} needed. ${c.pace.note}`,
    list(`Decisions not taken: ${rejected.length}`, rejected.slice(0, 3).map((x) =>
      `${x.symbol}, ${EVENT_LABELS[x.event_type as EventType]?.toLowerCase() ?? x.event_type}: ${x.rejection_reason}.`), "Nothing was turned down."),
    list("Rule changes", [
      ...rules.map((r) => `${r.reason} In force from ${clock(new Date(r.effective_at), "Asia/Kolkata")} IST on ${shortDate(ist(new Date(r.effective_at)).date)}.`),
      ...inbox.filter((m) => m.classification === "refused").map((m) => `Not applied ("${m.subject}"): ${m.action}`),
      ...(strangers ? [`${plural(strangers, "email")} about the pilot could not be confirmed as yours, so nothing in ${strangers === 1 ? "it" : "them"} was followed. If you sent ${strangers === 1 ? "it" : "them"}, please write from ${env.karthik}.`] : []),
    ], "None received."),
    list("Trust in our sources", trustMoves.filter((m) => m.kind === "source").map((m) =>
      `${bySource.get(m.key)?.name ?? m.key}: ${Number(m.before).toFixed(2)} to ${Number(m.after).toFixed(2)} after ${c.trades.find((t) => t.id === m.trade_id)?.code}.${m.after < m.before ? " It counts for less now." : ""}`),
    `No change. ${sources.filter((s) => Number(s.start_trust) > 0).map((s) => `${s.name} ${mean({ alpha: Number(s.alpha), beta: Number(s.beta) }).toFixed(2)}`).join(", ")}.`),
    ...(fed.length ? [list("Economic news, for context only", fed.map((f) => `${f.headline}: ${f.url}`), "")] : []),
    `Cost of running the system\n${usd(cost, 4)} at list price for ${tokens.toLocaleString("en-US")} AI tokens in ${plural(ai.length, "call")}. Hosting and data: $0, on free plans.`,
    `Dashboard\n${env.appUrl}/karthik`,
  ].join("\n\n");
  return { subject: `Anchorline pilot, ${day}: ${counts}, ${versus}`, text };
}

const lower = (s: string | null) => (s ? s.charAt(0).toLowerCase() + s.slice(1) : "");

/** Sends once per trading day, when the report time Karthik asked for has come. */
export async function reportIfDue(c: Ctx): Promise<void> {
  const here = ist(c.now);
  const opensAt = 20 * 60;
  const due = toMinutes(here.time) >= toMinutes(c.rules.report_time_ist);
  // Never late at night: if the evening was missed, the next report covers it.
  const tooLate = toMinutes(here.time) > Math.max(opensAt, toMinutes(c.rules.report_time_ist)) + 90;
  if (!c.state.go_live_at || !c.session.isTradingDay || !due || tooLate) {
    c.counts.report = "not due";
    return;
  }
  const { subject, text } = await composeReport(c);
  c.counts.report = await sendToKarthik({ kind: "report", dedupeKey: `report-${here.date}`, subject, text });
}

export async function goLiveEmail(c: Ctx): Promise<void> {
  const r = c.rules;
  await sendToKarthik({
    kind: "go_live", dedupeKey: "go-live", subject: "Anchorline pilot: trading has started",
    text: `The pilot is now trading by itself in the practice account, starting with ${usd(c.account.equity, 0)}.

The rules it follows
No stock above ${r.max_position_pct}% of the portfolio. At least ${r.cash_reserve_pct}% kept in cash. No borrowing and no betting against stocks.
Every position is opened on a specific piece of news and sold within ${r.max_hold_days} trading days. Each has a stop ${r.stop_loss_pct}% below and a target ${r.take_profit_pct}% above the price paid.
If the portfolio falls 5% in a day, buying stops until the next day. If it falls 12% from the start, everything is sold.

Reports
You will get one email each trading evening at ${r.report_time_ist} IST, before the US market opens.

Changing the rules
Reply to this email or write from this address. You will get an answer saying what changed and from when.

Dashboard
${env.appUrl}/karthik`,
  });
}

export async function killEmail(c: Ctx): Promise<void> {
  await sendToKarthik({
    kind: "kill", dedupeKey: "kill-switch", subject: "Anchorline pilot: trading has stopped",
    text: `${c.state.kill_reason}. The system is selling every position and will not buy again.\n\nEvery trade and its reason is on the dashboard:\n${env.appUrl}/karthik`,
  });
}

export async function finalReport(c: Ctx): Promise<void> {
  const closed = c.trades.filter((t) => t.status === "closed");
  const wins = closed.filter((t) => t.pnl! > 0);
  const total = movePct(c.state.start_equity, c.account.equity);
  const spy = c.state.start_spy ? movePct(c.state.start_spy, c.spy) : 0;
  const [sources, shadow] = await Promise.all([
    must<Source[]>(db().from("sources").select("*").gt("start_trust", 0)),
    must<{ value: number }[]>(db().from("anand_days").select("value").order("day", { ascending: false }).limit(1)),
  ]);
  const groups = (key: "event_type" | "source_id") => [...new Set(closed.map((t) => t[key]))].map((k) => {
    const of = closed.filter((t) => t[key] === k);
    return { name: key === "event_type" ? EVENT_LABELS[k as EventType] : SOURCE_LABELS[k] ?? k, n: of.length, pnl: of.reduce((a, t) => a + t.pnl!, 0) };
  }).sort((a, b) => b.pnl - a.pnl);
  const say = (g: { name: string; n: number; pnl: number }) => `${g.name}: ${plural(g.n, "trade")}, ${signedUsd(g.pnl)}`;
  const events = groups("event_type");
  const anand = shadow[0] ? movePct(c.state.start_equity, Number(shadow[0].value)) : null;
  await sendToKarthik({
    kind: "final", dedupeKey: "final-report", subject: `Anchorline pilot, final report: portfolio ${pct(total)} vs S&P 500 ${pct(spy)}, ${plural(closed.length, "completed trade")}`,
    text: [
      `The pilot ended on ${shortDate(PILOT_LAST_DAY)} with ${usd(c.account.equity)}, ${pct(total)} since the start. The S&P 500 moved ${pct(spy)} over the same days.`,
      `Totals\n${closed.length} completed trades of the ${PACE.target} needed. ${wins.length} made money and ${closed.length - wins.length} did not. ${closed.filter((t) => Number(t.excess_pct) > 0).length} beat the S&P 500 over the time they were held.`,
      list("What worked", events.filter((g) => g.pnl > 0).map(say), "No type of news made money overall."),
      list("What did not", events.filter((g) => g.pnl <= 0).map(say), "No type of news lost money overall."),
      list("Trust in our sources, start to finish", sources.map((s) => `${s.name}: ${Number(s.start_trust).toFixed(2)} to ${mean({ alpha: Number(s.alpha), beta: Number(s.beta) }).toFixed(2)}, ${s.wins} right and ${s.losses} wrong`), ""),
      anand === null ? "" : `Mr Anand's way\nPutting everything into the top-scored stock each day, and selling at that day's close, would have returned ${pct(anand)}. That is a calculation, not trades.`,
      list("Every trade", closed.map(tradeLine).map((l) => `${l}\n`), "None."),
      ...(c.trades.some((t) => LIVE.includes(t.status)) ? ["Some positions are still open. The dashboard shows which."] : []),
      `Dashboard\n${env.appUrl}/karthik`,
    ].filter(Boolean).join("\n\n"),
  });
}
