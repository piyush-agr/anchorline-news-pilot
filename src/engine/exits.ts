import { PILOT_LAST_DAY, TARGET_OF_CAP, TIME_EXIT_MIN_BEFORE_CLOSE, TRAIL_PCT, TRAIL_START_PCT, type Rules } from "@/config";
import { round } from "@/lib/format";
import { toMinutes, type Session, type TradingDay } from "@/lib/time";

/** The entry day is day 1. */
export const dayCount = (entryDate: string, today: string, calendar: TradingDay[]) =>
  calendar.filter((d) => d.date >= entryDate && d.date <= today).length;

export const bracketPrices = (fill: number, rules: Pick<Rules, "stop_loss_pct" | "take_profit_pct">) => ({
  stop: round(fill * (1 - rules.stop_loss_pct / 100)),
  target: round(fill * (1 + rules.take_profit_pct / 100)),
});

/** Break-even once up 5%, then 4% under the high. Never loosens. */
export function trailingStop(entry: number, high: number, currentStop: number): number {
  if (high < entry * (1 + TRAIL_START_PCT / 100)) return currentStop;
  return Math.max(currentStop, round(Math.max(entry, high * (1 - TRAIL_PCT / 100))));
}

export type TimedExit = "time" | "friday_close" | "rule_change" | null;

export function timedExit(entryDate: string, now: Date, s: Session, calendar: TradingDay[], rules: Rules): TimedExit {
  if (rules.close_all_by && now >= new Date(rules.close_all_by)) return "rule_change";
  const lastMinutes = toMinutes(s.now) >= toMinutes(s.close) - TIME_EXIT_MIN_BEFORE_CLOSE;
  if (s.today > PILOT_LAST_DAY || (s.today === PILOT_LAST_DAY && lastMinutes)) return "friday_close";
  const day = dayCount(entryDate, s.today, calendar);
  if (day > rules.max_hold_days || (day === rules.max_hold_days && lastMinutes)) return "time";
  return null;
}

export interface Position {
  tradeId: number;
  symbol: string;
  sector: string;
  qty: number;
  price: number;
  score: number;
}

export interface Adjustment {
  tradeId: number;
  qty: number;
  full: boolean;
  exitReason: "trim" | "rule_change";
  why: string;
}

/** Sales needed to bring the portfolio back inside the rules, after a price rise or a rule change. */
export function adjustments(positions: Position[], rules: Rules, equity: number, cash: number): Adjustment[] {
  const out = new Map<number, Adjustment>();
  const full = (pos: Position, why: string) => out.set(pos.tradeId, { tradeId: pos.tradeId, qty: pos.qty, full: true, exitReason: "rule_change", why });
  const value = (pos: Position) => (out.get(pos.tradeId)?.full ? 0 : (pos.qty - (out.get(pos.tradeId)?.qty ?? 0)) * pos.price);

  for (const pos of positions) {
    if (rules.excluded_symbols.includes(pos.symbol)) full(pos, `${pos.symbol} is now excluded`);
    else if (rules.excluded_sectors.includes(pos.sector)) full(pos, `${pos.sector} is now excluded`);
    else if (rules.allowed_universe && !rules.allowed_universe.includes(pos.symbol)) full(pos, `${pos.symbol} is no longer on the allowed list`);
  }

  const weakestFirst = () => positions.filter((x) => !out.get(x.tradeId)?.full).sort((a, b) => a.score - b.score);

  // The pace manager may hold more than max_positions at a smaller size, so only a cut below what is held counts.
  for (const pos of positions) {
    if (value(pos) > equity * (rules.max_position_pct / 100)) {
      const keep = Math.floor((equity * (rules.max_position_pct / 100) * TARGET_OF_CAP) / pos.price);
      const qty = pos.qty - keep;
      if (qty > 0) out.set(pos.tradeId, {
        tradeId: pos.tradeId, qty, full: keep === 0, exitReason: "trim",
        why: `${pos.symbol} was above ${rules.max_position_pct}% of the portfolio`,
      });
    }
  }

  for (const sector of new Set(positions.map((x) => x.sector))) {
    const inSector = () => positions.filter((x) => x.sector === sector).reduce((a, x) => a + value(x), 0);
    // Price drift alone should not force sector sales, so allow two points over the cap.
    for (const pos of weakestFirst().filter((x) => x.sector === sector)) {
      if (inSector() <= equity * ((rules.sector_cap_pct + 2) / 100)) break;
      full(pos, `${sector} was above ${rules.sector_cap_pct}% of the portfolio`);
    }
  }

  const raised = () => positions.reduce((a, x) => a + (x.qty * x.price - value(x)), 0);
  for (const pos of weakestFirst()) {
    // One point of slack: fills move cash slightly and should not trigger sales.
    if (cash + raised() >= equity * (Math.max(0, rules.cash_reserve_pct - 1) / 100)) break;
    full(pos, `Cash was below the ${rules.cash_reserve_pct}% reserve`);
  }
  return [...out.values()];
}

/** Only used when Karthik lowers the position limit. */
export function overCount(positions: Position[], maxPositions: number): Adjustment[] {
  return [...positions].sort((a, b) => a.score - b.score).slice(0, Math.max(0, positions.length - maxPositions)).map((x) => ({
    tradeId: x.tradeId, qty: x.qty, full: true, exitReason: "rule_change" as const, why: `More than ${maxPositions} positions were open`,
  }));
}
