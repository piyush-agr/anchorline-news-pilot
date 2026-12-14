import { z } from "zod";
import { BASE_RULES, EVENT_TYPES, SECTORS, type Rules } from "@/config";

/** What each field may be set to. Outside this range the change is refused and the reply says why. */
const SCHEMAS: { [K in keyof Rules]: z.ZodType<Rules[K]> } = {
  max_position_pct: z.number().min(1).max(20),
  stop_loss_pct: z.number().min(1).max(15),
  take_profit_pct: z.number().min(1).max(50),
  max_hold_days: z.number().int().min(1).max(5),
  cash_reserve_pct: z.number().min(0).max(100),
  sector_cap_pct: z.number().min(1).max(100),
  max_positions: z.number().int().min(0).max(25),
  excluded_sectors: z.array(z.enum(SECTORS)) as unknown as z.ZodType<string[]>,
  excluded_symbols: z.array(z.string().regex(/^[A-Z.]{1,6}$/)),
  allowed_universe: z.array(z.string().regex(/^[A-Z.]{1,6}$/)).min(1).nullable(),
  excluded_event_types: z.array(z.enum(EVENT_TYPES)) as unknown as z.ZodType<string[]>,
  excluded_sources: z.array(z.enum(["sec_edgar", "press_release", "alpaca_news"])) as unknown as z.ZodType<string[]>,
  min_score: z.number().min(40).max(100),
  min_price: z.number().min(1).max(5000),
  max_new_positions_per_day: z.number().int().min(0).max(25).nullable(),
  entry_start_et: z.string().regex(/^\d\d:\d\d$/),
  entry_end_et: z.string().regex(/^\d\d:\d\d$/),
  close_all_by: z.iso.datetime({ offset: true }).nullable(),
  report_time_ist: z.string().regex(/^(1[2-9]|[2][0-3]):\d\d$/),
  trading_paused: z.boolean(),
  extra_conditions: z.array(z.string().min(5).max(300)),
};

export const RULE_FIELDS = Object.keys(SCHEMAS) as (keyof Rules)[];

const LIST_FIELDS = new Set<keyof Rules>(["excluded_sectors", "excluded_symbols", "excluded_event_types", "excluded_sources", "extra_conditions"]);

export function validateChange(field: string, value: unknown): { ok: true; field: keyof Rules; value: unknown } | { ok: false; why: string } {
  if (!RULE_FIELDS.includes(field as keyof Rules)) return { ok: false, why: `"${field}" is not a rule I can set` };
  const key = field as keyof Rules;
  let v = value;
  if (LIST_FIELDS.has(key) && typeof v === "string") v = v.split(",").map((s) => s.trim()).filter(Boolean);
  if ((key.endsWith("symbols") || key === "allowed_universe") && Array.isArray(v)) v = v.map((s) => String(s).toUpperCase());
  if (typeof BASE_RULES[key] === "number" && typeof v === "string" && v.trim() !== "") v = Number(v.replace("%", ""));
  const parsed = SCHEMAS[key].safeParse(v);
  if (!parsed.success) return { ok: false, why: `${JSON.stringify(value)} is outside the range allowed for ${label(key)}` };
  return { ok: true, field: key, value: parsed.data };
}

export interface RulesVersion {
  patch: Partial<Rules>;
  effective_at: string;
}

/** Applies every version in force at `now`, oldest first. List fields accumulate; the rest replace. */
export function currentRules(versions: RulesVersion[], now: Date): { rules: Rules; emailed: Set<keyof Rules> } {
  const rules: Rules = structuredClone(BASE_RULES);
  const emailed = new Set<keyof Rules>();
  const inForce = versions
    .filter((v) => new Date(v.effective_at) <= now)
    .sort((a, b) => a.effective_at.localeCompare(b.effective_at));
  for (const v of inForce) {
    for (const [k, value] of Object.entries(v.patch) as [keyof Rules, unknown][]) {
      emailed.add(k);
      const next = LIST_FIELDS.has(k) && (value as string[]).length > 0
        ? [...new Set([...(rules[k] as string[]), ...(value as string[])])]
        : value;
      Object.assign(rules, { [k]: next });
    }
  }
  return { rules, emailed };
}

const LABELS: Record<keyof Rules, string> = {
  max_position_pct: "largest single stock, % of portfolio",
  stop_loss_pct: "stop loss, %",
  take_profit_pct: "profit target, %",
  max_hold_days: "longest holding period, trading days",
  cash_reserve_pct: "cash kept back, %",
  sector_cap_pct: "most in one sector, %",
  max_positions: "most open positions",
  excluded_sectors: "sectors not to buy",
  excluded_symbols: "stocks not to buy",
  allowed_universe: "only these stocks",
  excluded_event_types: "news types not to trade on",
  excluded_sources: "news sources not to use",
  min_score: "lowest score to trade",
  min_price: "lowest share price, $",
  max_new_positions_per_day: "most new positions a day",
  entry_start_et: "earliest buying time, ET",
  entry_end_et: "latest buying time, ET",
  close_all_by: "sell everything by",
  report_time_ist: "daily report time, IST",
  trading_paused: "new buying paused",
  extra_conditions: "other conditions",
};

export const label = (k: keyof Rules) => LABELS[k];

export const showValue = (v: unknown): string =>
  v === null ? "none" : typeof v === "boolean" ? (v ? "yes" : "no") : Array.isArray(v) ? v.join(", ") || "none" : String(v);
