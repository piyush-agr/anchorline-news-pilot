import { CHASE_LIMIT_PCT, DAILY_PAUSE_PCT, KILL_PCT, LAST_DAY_ENTRY_CUTOFF_ET, PAPER_URL, PILOT_LAST_DAY, type Rules } from "@/config";
import { movePct } from "./score";
import type { Limits } from "./pace";
import type { Session } from "@/lib/time";

export interface Held {
  symbol: string;
  sector: string;
  value: number;
}

export interface EntryIntent {
  side: "entry";
  symbol: string;
  sector: string;
  qty: number;
  limitPrice: number;
  score: number;
  eventType: string;
  sourceId: string;
  newsUrl: string;
  reason: string;
  priceAtNews: number | null;
  priceNow: number;
}

export interface ExitIntent {
  side: "exit";
  symbol: string;
  qty: number;
}

export type Intent = EntryIntent | ExitIntent;

export interface GateContext {
  baseUrl: string;
  tradingEnabled: boolean;
  session: Session;
  killSwitch: boolean;
  equity: number;
  lastEquity: number;
  startEquity: number;
  cash: number;
  /** Filled positions plus unfilled entries, at current value. */
  held: Held[];
  enteredToday: number;
  inUniverse: boolean;
  rules: Rules;
  limits: Limits;
}

export interface Check {
  name: string;
  pass: boolean;
  why: string;
}

export interface GateResult {
  ok: boolean;
  checks: Check[];
  rejectedBy: string | null;
  reason: string | null;
}

/** Failures that can clear later the same day, so the idea stays on the list. */
export const RETRYABLE = new Set(["trading enabled", "market hours", "positions", "cash", "sector cap", "daily count"]);

const p = (n: number) => `${n.toFixed(1)}%`;

/** Pure: no network, no clock. Every order passes through here. Stops at the first failure. */
export function checkOrder(intent: Intent, c: GateContext): GateResult {
  const steps: [string, () => boolean, () => string][] = [
    ["paper account", () => c.baseUrl === PAPER_URL, () => "The broker address is not the paper account"],
  ];

  if (intent.side === "exit") {
    steps.push(
      ["market hours", () => c.session.isOpen, () => "The market is closed"],
      ["quantity", () => intent.qty > 0, () => "Nothing to sell"],
    );
    return run(steps);
  }

  const { rules: r, limits: l, session: s } = c;
  const cost = intent.qty * intent.limitPrice;
  const own = c.held.filter((h) => h.symbol === intent.symbol).reduce((a, h) => a + h.value, 0);
  const sector = c.held.filter((h) => h.sector === intent.sector).reduce((a, h) => a + h.value, 0);
  const ofEquity = (v: number) => (v / c.equity) * 100;
  const dayMove = movePct(c.lastEquity, c.equity);
  const fall = movePct(c.startEquity, c.equity);
  const chase = intent.priceAtNews ? movePct(intent.priceAtNews, intent.priceNow) : 0;
  const lastDayCutoff = s.today >= PILOT_LAST_DAY ? LAST_DAY_ENTRY_CUTOFF_ET : "23:59";
  const cutoff = r.entry_end_et < lastDayCutoff ? r.entry_end_et : lastDayCutoff;

  steps.push(
    ["trading enabled", () => c.tradingEnabled, () => "Trading is switched off"],
    ["paused by Karthik", () => !r.trading_paused, () => "New buying is paused on Karthik's instruction"],
    ["market hours", () => s.isOpen && s.now >= r.entry_start_et, () => (s.isOpen ? `Buying starts at ${r.entry_start_et} ET` : "The market is closed")],
    ["entry cutoff", () => s.today <= PILOT_LAST_DAY && s.now < cutoff, () => `No new positions after ${cutoff} ET`],
    ["kill switch", () => !c.killSwitch && fall > -KILL_PCT, () => `The portfolio is ${p(-fall)} below its starting value, so trading has stopped`],
    ["daily pause", () => dayMove > -DAILY_PAUSE_PCT, () => `The portfolio is down ${p(-dayMove)} today, past the ${DAILY_PAUSE_PCT}% pause line`],
    ["news link", () => intent.newsUrl.startsWith("http") && intent.reason.length > 20, () => "No news link or written reason"],
    ["score", () => intent.score >= l.minScore, () => `Score ${intent.score} is below the ${l.minScore} needed`],
    ["universe", () => c.inUniverse && (r.allowed_universe === null || r.allowed_universe.includes(intent.symbol)), () => `${intent.symbol} is outside the stocks the pilot may buy`],
    ["excluded", () => !r.excluded_symbols.includes(intent.symbol) && !r.excluded_sectors.includes(intent.sector)
      && !r.excluded_event_types.includes(intent.eventType) && !r.excluded_sources.includes(intent.sourceId),
    () => `${intent.symbol} falls under an exclusion Karthik set`],
    ["price floor", () => intent.priceNow >= r.min_price, () => `The share price is below $${r.min_price}`],
    ["already moved", () => chase <= CHASE_LIMIT_PCT, () => `Already moved ${p(chase)} since the news`],
    ["duplicate", () => own === 0, () => `Already holding or buying ${intent.symbol}`],
    ["positions", () => c.held.length < l.maxPositions, () => `All ${l.maxPositions} positions are in use`],
    ["daily count", () => r.max_new_positions_per_day === null || c.enteredToday < r.max_new_positions_per_day, () => `Already opened ${c.enteredToday} positions today`],
    ["cash", () => intent.qty > 0 && c.cash - cost >= c.equity * (r.cash_reserve_pct / 100), () => `Buying would leave less than ${r.cash_reserve_pct}% in cash`],
    ["single stock cap", () => ofEquity(own + cost) <= r.max_position_pct, () => `${intent.symbol} would be ${p(ofEquity(own + cost))} of the portfolio, above the ${r.max_position_pct}% cap`],
    ["sector cap", () => ofEquity(sector + cost) <= r.sector_cap_pct, () => `${intent.sector} would be ${p(ofEquity(sector + cost))} of the portfolio, above the ${r.sector_cap_pct}% cap`],
  );
  return run(steps);
}

function run(steps: [string, () => boolean, () => string][]): GateResult {
  const checks: Check[] = [];
  for (const [name, test, why] of steps) {
    const pass = test();
    checks.push({ name, pass, why: pass ? "Passed" : why() });
    if (!pass) return { ok: false, checks, rejectedBy: name, reason: why() };
  }
  return { ok: true, checks, rejectedBy: null, reason: null };
}
