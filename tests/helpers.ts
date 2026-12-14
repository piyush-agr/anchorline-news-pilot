import { BASE_RULES, PAPER_URL, TARGET_OF_CAP } from "@/config";
import type { EntryIntent, GateContext } from "@/engine/gate";
import { limitsFor } from "@/engine/pace";
import type { TradingDay } from "@/lib/time";

export const calendar: TradingDay[] = ["2026-12-11", "2026-12-14", "2026-12-15", "2026-12-16", "2026-12-17", "2026-12-18", "2026-12-21"]
  .map((date) => ({ date, open: "09:30", close: "16:00" }));

export const at = (date: string, now: string) => {
  const isTradingDay = calendar.some((d) => d.date === date);
  return { today: date, now, isTradingDay, isOpen: isTradingDay && now >= "09:30" && now < "16:00", close: "16:00" };
};

export const context = (over: Partial<GateContext> = {}): GateContext => ({
  baseUrl: PAPER_URL,
  tradingEnabled: true,
  session: at("2026-12-15", "11:00"),
  killSwitch: false,
  equity: 100_000,
  lastEquity: 100_000,
  startEquity: 100_000,
  cash: 100_000,
  held: [],
  enteredToday: 0,
  inUniverse: true,
  rules: BASE_RULES,
  limits: limitsFor(BASE_RULES, new Set(), 0, TARGET_OF_CAP),
  ...over,
});

export const entry = (over: Partial<EntryIntent> = {}): EntryIntent => ({
  side: "entry", symbol: "AVGO", sector: "Information Technology", qty: 50, limitPrice: 180, score: 70,
  eventType: "guidance_raise", sourceId: "sec_edgar", newsUrl: "https://www.sec.gov/x",
  reason: "Raised full-year revenue guidance to $14.2bn.", priceAtNews: 178, priceNow: 180, ...over,
});
