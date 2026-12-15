import "server-only";
import { EVENT_LABELS, FULL_SIZE_TRUST, KILL_PCT, DAILY_PAUSE_PCT, PACE, SOURCE_LABELS, TARGET_OF_CAP, type EventType } from "@/config";
import { db, must } from "@/adapters/db";
import { currentRules, label, showValue } from "@/engine/rules";
import { limitsFor } from "@/engine/pace";
import { movePct } from "@/engine/score";
import { eventPrior, mean } from "@/engine/trust";
import { env } from "@/lib/env";
import { et } from "@/lib/time";
import { universe } from "@/lib/universe";
import type { AiCall, Candidate, EmailIn, EmailOut, EquityPoint, EventPrior, RulesRow, RunRow, Source, State, Trade } from "@/lib/types";

const n = (v: unknown) => (v === null || v === undefined ? null : Number(v));

interface OrderRow { trade_id: number; client_order_id: string | null; side: string; type: string; status: string; qty: number; filled_qty: number; filled_avg_price: number | null; limit_price: number | null; stop_price: number | null; filled_at: string | null; submitted_at: string }
interface HistoryRow { kind: string; key: string; before: number; after: number; trade_id: number; created_at: string }

const eventLabel = (e: string) => EVENT_LABELS[e as EventType] ?? e;

/** Weekday trading days between two dates. The pilot week has no holidays. */
const daysHeld = (from: string, to: string) => {
  let count = 0;
  for (let d = new Date(`${from}T12:00:00Z`); d <= new Date(`${to}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + 1)) if (d.getUTCDay() % 6) count++;
  return count;
};

function timetable(now: Date, runs: RunRow[]) {
  const t = et(now);
  const weekday = ![0, 6].includes(new Date(`${t.date}T12:00:00Z`).getUTCDay());
  const inWindow = weekday && t.time >= "09:00" && t.time < "16:00";
  const last = (job: string) => runs.find((r) => r.job === job && r.status !== "skipped");
  const minutes = (r?: RunRow) => (r ? Math.floor((now.getTime() - new Date(r.started_at).getTime()) / 60_000) : null);
  const cycleAge = minutes(last("cycle"));
  const inboxAge = minutes(last("inbox"));
  const late: string[] = [];
  // The first check is due at 9:00, so allow a few minutes before calling it late.
  if (inWindow && t.time >= "09:12" && (cycleAge === null || cycleAge > 11)) late.push(cycleAge === null ? "The market check has not run" : `Last market check ${cycleAge} min ago`);
  if (inboxAge !== null && inboxAge > 25) late.push(`Last inbox check ${inboxAge} min ago`);
  const next = new Date(Math.ceil((now.getTime() + 1000) / 300_000) * 300_000);
  if (!(weekday && et(next).time >= "09:00" && et(next).time < "16:00")) {
    const d = new Date(now);
    if (!weekday || t.time >= "09:00") d.setUTCDate(d.getUTCDate() + 1);
    while ([0, 6].includes(new Date(`${et(d).date}T12:00:00Z`).getUTCDay())) d.setUTCDate(d.getUTCDate() + 1);
    next.setTime(new Date(`${et(d).date}T14:00:00Z`).getTime());
  }
  return { late, lastCycle: last("cycle")?.started_at ?? null, nextCycle: next.toISOString() };
}

async function build() {
  const now = new Date();
  const client = db();
  const all = <T>(table: string, order: string, limit = 1000) => must<T[]>(client.from(table).select("*").order(order, { ascending: false }).limit(limit));
  const [state, rulesRows, equityRows, tradeRows, orders, history, sources, priors, rejectedRows, candidates, families, anand, out, inbox, ai, runs] = await Promise.all([
    must<State>(client.from("config_state").select("*").eq("id", 1).single()),
    all<RulesRow>("rules_versions", "id"), all<EquityPoint>("equity_snapshots", "at"), all<Trade>("trades", "id"), all<OrderRow>("orders", "submitted_at"),
    all<HistoryRow>("source_trust_history", "id"), all<Source>("sources", "start_trust"), all<EventPrior>("event_priors", "start_prior"),
    must<Candidate[]>(client.from("candidates").select("*").eq("kind", "entry").in("decision", ["rejected", "planned"]).not("rejection_reason", "is", null).order("id", { ascending: false }).limit(200)),
    must<Pick<Candidate, "id" | "risks" | "checks" | "model" | "expected_move_pct">[]>(client.from("candidates").select("id,risks,checks,model,expected_move_pct").in("decision", ["traded"]).limit(500)),
    must<{ id: number; name: string; share_pct: number }[]>(client.from("families").select("*").order("id")),
    must<{ day: string; symbol: string | null; return_pct: number | null; value: number }[]>(client.from("anand_days").select("*").order("day")),
    all<EmailOut>("emails_out", "id", 60), all<EmailIn>("emails_in", "id", 100), all<AiCall>("ai_calls", "at"), all<RunRow>("runs", "id", 400),
  ]);

  const { rules, emailed } = currentRules(rulesRows, now);
  const [hour, minute] = rules.report_time_ist.split(":").map(Number);
  const reportTime = `${hour! % 12 || 12}:${String(minute).padStart(2, "0")} ${hour! < 12 ? "am" : "pm"}`;
  const limits = limitsFor(rules, emailed, state.pace_stage, TARGET_OF_CAP);
  const start = Number(state.start_equity);
  // Before go-live every point is a dry run, so the chart starts when trading does.
  const points = equityRows.reverse().filter((p) => !state.go_live_at || new Date(p.at) >= new Date(state.go_live_at)).map((p) => ({ at: p.at, equity: Number(p.equity), cash: Number(p.cash), spy: Number(p.spy), last: n(p.last_equity), close: p.is_close }));
  const spyStart = n(state.start_spy) ?? points[0]?.spy ?? null;
  const curve = points.map((p) => ({ t: p.at, value: p.equity, port: movePct(start, p.equity), spy: spyStart ? movePct(spyStart, p.spy) : 0 }));
  const latest = points.at(-1) ?? null;
  const equity = latest?.equity ?? start;
  const today = et(now).date;
  const latestDay = latest ? et(new Date(latest.at)).date : null;

  const trades = tradeRows.filter((t) => ["pending", "open", "closing", "closed"].includes(t.status)).map((t) => {
    const cand = candidates.find((c) => c.id === t.candidate_id);
    const entry = n(t.entry_price);
    const last = n(t.last_price) ?? entry;
    const pnlPct = t.status === "closed" ? n(t.pnl_pct) : entry && last ? movePct(entry, last) : null;
    return {
      id: t.id, code: t.code, symbol: t.symbol, company: t.company ?? t.symbol, sector: t.sector, event: eventLabel(t.event_type), eventType: t.event_type,
      source: SOURCE_LABELS[t.source_id] ?? t.source_id, reason: t.reason, quote: t.evidence_quote, headline: t.headline, url: t.news_url,
      links: t.links.map((l) => ({ ...l, source: SOURCE_LABELS[l.source] ?? l.source })), newsAt: t.news_published_at, confidence: t.confidence, score: Number(t.score),
      status: t.status, qty: t.qty, entry, entryAt: t.entry_at, stop: n(t.stop_price), target: n(t.target_price), last, trailing: t.trailing,
      exit: n(t.exit_price), exitAt: t.exit_at, exitReason: t.exit_reason, exitNote: t.exit_note, pnlPct,
      pnl: t.status === "closed" ? n(t.pnl) : entry && last ? (last - entry) * t.qty : null,
      spyPct: t.status === "closed" ? n(t.spy_return_pct) : t.spy_entry && latest ? movePct(Number(t.spy_entry), latest.spy) : null,
      day: t.entry_at ? daysHeld(et(new Date(t.entry_at)).date, today) : null,
      value: last ? last * t.qty : 0,
      risks: cand?.risks ?? null, model: cand?.model ?? null,
      orders: orders.filter((o) => o.trade_id === t.id).map((o) => ({
        id: o.client_order_id, side: o.side, type: o.type, status: o.status, qty: n(o.qty), filled: Number(o.filled_qty), price: n(o.filled_avg_price) ?? n(o.limit_price) ?? n(o.stop_price), at: o.filled_at ?? o.submitted_at,
      })).reverse(),
      lessons: history.filter((h) => h.trade_id === t.id).map((h) => ({
        name: h.kind === "source" ? SOURCE_LABELS[h.key] ?? h.key : eventLabel(h.key), before: Number(h.before), after: Number(h.after),
      })),
    };
  });
  const open = trades.filter((t) => t.status === "open" || t.status === "closing");
  const closed = trades.filter((t) => t.status === "closed");

  const share = (v: number) => (equity ? (v / equity) * 100 : 0);
  const biggest = [...open].sort((a, b) => b.value - a.value)[0];
  const sectors = new Map<string, number>();
  open.forEach((t) => sectors.set(t.sector, (sectors.get(t.sector) ?? 0) + t.value));
  const topSector = [...sectors].sort((a, b) => b[1] - a[1])[0];
  const cashPct = share(latest?.cash ?? start);
  const todayPct = latest?.last && latestDay === today ? movePct(latest.last, equity) : 0;
  const fall = Math.max(0, -movePct(start, equity));

  const day = (iso: string) => et(new Date(iso)).date;
  const costDays = [...new Set(ai.map((a) => day(a.at)))].sort();
  const purposes = [...new Set(ai.map((a) => a.purpose))];

  return {
    generatedAt: now.toISOString(),
    live: !!state.go_live_at,
    goLiveAt: state.go_live_at,
    stopped: state.kill_switch ? state.kill_reason ?? "Trading has stopped" : null,
    paused: state.pause_day === today,
    buyingPaused: rules.trading_paused,
    system: timetable(now, runs),
    summary: {
      equity, start, returnPct: movePct(start, equity), spyPct: curve.at(-1)?.spy ?? 0, todayPct,
      todayUsd: latest?.last && latestDay === today ? equity - latest.last : 0, cash: latest?.cash ?? start, cashPct,
      completed: closed.length, target: PACE.target, costToday: ai.filter((a) => day(a.at) === today).reduce((a, x) => a + Number(x.cost_usd), 0),
    },
    pace: { stage: state.pace_stage, note: state.pace_note },
    curve,
    guardrails: [
      { name: "Largest position", value: biggest ? share(biggest.value) : 0, limit: rules.max_position_pct, floor: false, detail: biggest?.symbol ?? "None held" },
      { name: "Most in one sector", value: topSector ? share(topSector[1]) : 0, limit: rules.sector_cap_pct, floor: false, detail: topSector?.[0] ?? "None held" },
      { name: "Cash", value: cashPct, limit: rules.cash_reserve_pct, floor: true, detail: "Never below this line" },
      { name: "Loss today", value: Math.max(0, -todayPct), limit: DAILY_PAUSE_PCT, floor: false, detail: "Buying stops at this line" },
      { name: "Loss since the start", value: fall, limit: KILL_PCT, floor: false, detail: "Everything is sold at this line" },
    ],
    trades,
    rejected: rejectedRows.map((r) => ({
      id: r.id, at: r.created_at, symbol: r.symbol, company: universe.get(r.symbol)?.name ?? r.symbol, event: eventLabel(r.event_type), source: SOURCE_LABELS[r.source_id ?? ""] ?? "", score: n(r.score),
      why: r.rejection_reason!, url: r.news_url, headline: r.headline, waiting: r.decision === "planned",
    })),
    sources: sources.filter((s) => Number(s.start_trust) > 0).map((s) => ({
      id: s.id, name: s.name, trust: mean({ alpha: Number(s.alpha), beta: Number(s.beta) }), wins: s.wins, losses: s.losses,
      sizeNote: mean({ alpha: Number(s.alpha), beta: Number(s.beta) }) < FULL_SIZE_TRUST,
      history: [Number(s.start_trust), ...history.filter((h) => h.kind === "source" && h.key === s.id).reverse().map((h) => Number(h.after))],
    })),
    events: priors.map((p) => ({
      id: p.id, name: eventLabel(p.id), prior: eventPrior(Number(p.start_prior), { alpha: Number(p.alpha), beta: Number(p.beta) }), wins: p.wins, losses: p.losses,
      history: [Number(p.start_prior), ...history.filter((h) => h.kind === "event" && h.key === p.id).reverse().map((h) => Number(h.after))],
    })),
    rules: {
      version: rulesRows.length,
      now: [
        ["Largest single stock", `${rules.max_position_pct}% of the portfolio`], ["Size of a new position", `up to ${limits.targetPct.toFixed(1)}%`],
        ["Open positions", `${limits.maxPositions} at most`], ["Cash kept back", `${rules.cash_reserve_pct}%`], ["Most in one sector", `${rules.sector_cap_pct}%`],
        ["Stop loss", `${rules.stop_loss_pct}% below the price paid`], ["Profit target", `${rules.take_profit_pct}% above the price paid`],
        ["Longest hold", `${rules.max_hold_days} trading days`], ["Score needed to buy", `${limits.minScore} of 100`], ["Daily report", `${reportTime} India time`],
        ...(["excluded_sectors", "excluded_symbols", "allowed_universe", "excluded_event_types", "excluded_sources", "max_new_positions_per_day", "close_all_by", "extra_conditions"] as const)
          .filter((k) => emailed.has(k)).map((k) => [label(k).charAt(0).toUpperCase() + label(k).slice(1), showValue(rules[k])]),
      ] as [string, string][],
      changes: rulesRows.map((r) => ({ id: r.id, reason: r.reason, quote: r.quote, from: r.effective_at, at: r.created_at })),
    },
    emailsOut: out.map((e) => ({ id: e.id, subject: e.subject, body: e.body_text, at: e.created_at, status: e.status })),
    // This page is public and the inbox is someone's school account, so other senders are never named here.
    emailsIn: inbox.map((e) => e.verified
      ? { id: e.id, from: "Karthik", subject: e.subject ?? "", body: e.body, at: e.received_at, classification: e.classification, action: e.action }
      : { id: e.id, from: e.verification ? "Unconfirmed sender" : "Other sender", subject: null, body: null, at: e.received_at, classification: "ignored", action: e.asks_for_change ? "Looked like it was about the pilot. Not followed, not answered." : "Not about the pilot. Not opened." }),
    costs: {
      byDay: costDays.map((d) => ({ day: d, usd: ai.filter((a) => day(a.at) === d).reduce((a, x) => a + Number(x.cost_usd), 0), calls: ai.filter((a) => day(a.at) === d).length })),
      byPurpose: purposes.map((p) => {
        const of = ai.filter((a) => a.purpose === p);
        return { purpose: p, calls: of.length, failed: of.filter((a) => !a.ok).length, tokens: of.reduce((a, x) => a + x.tokens_in + x.tokens_out, 0), usd: of.reduce((a, x) => a + Number(x.cost_usd), 0) };
      }).sort((a, b) => b.calls - a.calls),
    },
    runs: runs.slice(0, 80),
    lastRuns: [...new Set(runs.map((r) => r.job))].map((j) => runs.find((r) => r.job === j)!),
    families: families.map((f) => ({ id: f.id, name: f.name, share: Number(f.share_pct) })),
    anand: anand.map((a) => ({ day: a.day, symbol: a.symbol, pct: n(a.return_pct), value: Number(a.value) })),
    reportTime,
    dryRun: env.dryRun,
    holdDays: rules.max_hold_days,
  };
}

export type Dashboard = Awaited<ReturnType<typeof build>>;
export type TradeView = Dashboard["trades"][number];

let cached: { at: number; data: Promise<Dashboard> } | null = null;

/** Shared for a few seconds, so many open browsers cost one set of queries. */
export function getDashboard(): Promise<Dashboard> {
  if (!cached || Date.now() - cached.at > 8000) {
    const data = build();
    cached = { at: Date.now(), data };
    data.catch(() => (cached = null));
  }
  return cached.data;
}
