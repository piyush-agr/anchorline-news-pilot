import { TARGET_OF_CAP, type Rules } from "@/config";
import { alpaca, type Account, type Alpaca } from "@/adapters/alpaca";
import { db, must } from "@/adapters/db";
import type { GateContext, Held } from "@/engine/gate";
import { limitsFor, pace, type Limits, type PaceState } from "@/engine/pace";
import { currentRules } from "@/engine/rules";
import { env } from "@/lib/env";
import { session, type Session, type TradingDay } from "@/lib/time";
import type { RulesRow, State, Trade } from "@/lib/types";

export const LIVE = ["pending", "open", "closing"];

export interface Ctx {
  now: Date;
  broker: Alpaca;
  calendar: TradingDay[];
  session: Session;
  account: Account;
  state: State;
  rules: Rules;
  emailed: Set<keyof Rules>;
  limits: Limits;
  pace: PaceState;
  trades: Trade[];
  spy: number;
  errors: string[];
  counts: Record<string, number | string>;
}

export async function loadRules(now: Date) {
  return currentRules(await must<RulesRow[]>(db().from("rules_versions").select("*")), now);
}

export const loadState = () => must<State>(db().from("config_state").select("*").eq("id", 1).single());
export const saveState = (patch: Partial<State>) =>
  must(db().from("config_state").update({ ...patch, updated_at: new Date().toISOString() }).eq("id", 1));

export async function loadCtx(errors: string[], counts: Ctx["counts"]): Promise<Ctx> {
  const now = new Date();
  const broker = alpaca();
  const [calendar, account, state, { rules, emailed }, trades, snaps] = await Promise.all([
    broker.calendar("2026-12-01", "2026-12-31"),
    broker.account(),
    loadState(),
    loadRules(now),
    must<Trade[]>(db().from("trades").select("*").order("id")),
    broker.snapshots(["SPY"]),
  ]);
  const s = session(now, calendar);
  const completed = trades.filter((t) => t.status === "closed").length;
  const open = trades.filter((t) => LIVE.includes(t.status)).length;
  const paceState = pace(completed, open, s);
  return {
    now, broker, calendar, session: s, account, state, rules, emailed, trades, errors, counts,
    pace: paceState,
    limits: limitsFor(rules, emailed, paceState.stage, TARGET_OF_CAP),
    spy: snaps.SPY?.latestTrade?.p ?? 0,
  };
}

/** What the gate needs. Unfilled entries count as held, and their cost is taken off cash, because Alpaca does not do that. */
export function gateContext(c: Ctx, symbolInUniverse: boolean): GateContext {
  const live = c.trades.filter((t) => LIVE.includes(t.status));
  const held: Held[] = live.map((t) => ({
    symbol: t.symbol, sector: t.sector, value: t.qty * (t.status === "pending" ? t.entry_limit! : t.last_price ?? t.entry_price!),
  }));
  const committed = live.filter((t) => t.status === "pending").reduce((a, t) => a + t.qty * t.entry_limit!, 0);
  return {
    baseUrl: env.alpacaUrl,
    tradingEnabled: env.tradingEnabled,
    session: c.session,
    killSwitch: c.state.kill_switch,
    equity: c.account.equity,
    lastEquity: c.account.last_equity,
    startEquity: c.state.start_equity,
    cash: c.account.cash - committed,
    held,
    enteredToday: c.trades.filter((t) => t.submitted_at.slice(0, 10) === c.now.toISOString().slice(0, 10) && !["not_filled", "failed"].includes(t.status)).length,
    inUniverse: symbolInUniverse,
    rules: c.rules,
    limits: c.limits,
  };
}
