import { describe, expect, it } from "vitest";
import { BASE_RULES } from "@/config";
import { checkOrder, type GateContext, type EntryIntent } from "@/engine/gate";
import { at, context, entry } from "./helpers";

const rejectedBy = (i: Partial<EntryIntent>, c: Partial<GateContext> = {}) => checkOrder(entry(i), context(c)).rejectedBy;
const held = (symbol: string, value: number, sector = "Energy") => ({ symbol, sector, value });

describe("order gate, entries", () => {
  it("passes a sound order and records every check", () => {
    const r = checkOrder(entry(), context());
    expect(r.ok).toBe(true);
    expect(r.checks.every((c) => c.pass)).toBe(true);
  });

  it.each<[string, Partial<EntryIntent>, Partial<GateContext>]>([
    ["paper account", {}, { baseUrl: "https://api.alpaca.markets" }],
    ["trading enabled", {}, { tradingEnabled: false }],
    ["paused by Karthik", {}, { rules: { ...BASE_RULES, trading_paused: true } }],
    ["market hours", {}, { session: at("2026-12-15", "17:00") }],
    ["market hours", {}, { session: at("2026-12-15", "09:40") }],
    ["entry cutoff", {}, { session: at("2026-12-18", "12:00") }],
    ["entry cutoff", {}, { session: at("2026-12-21", "10:00") }],
    ["kill switch", {}, { killSwitch: true }],
    ["kill switch", {}, { equity: 88_000, lastEquity: 88_000 }],
    ["daily pause", {}, { equity: 95_000 }],
    ["news link", { newsUrl: "" }, {}],
    ["score", { score: 54.9 }, {}],
    ["universe", {}, { inUniverse: false }],
    ["universe", {}, { rules: { ...BASE_RULES, allowed_universe: ["MSFT"] } }],
    ["excluded", {}, { rules: { ...BASE_RULES, excluded_sectors: ["Information Technology"] } }],
    ["excluded", {}, { rules: { ...BASE_RULES, excluded_symbols: ["AVGO"] } }],
    ["already moved", { priceAtNews: 168, priceNow: 180 }, {}],
    ["duplicate", {}, { held: [held("AVGO", 9_000)] }],
    ["positions", {}, { held: Array.from({ length: 10 }, (_, i) => held(`S${i}`, 100)) }],
    ["daily count", {}, { enteredToday: 2, rules: { ...BASE_RULES, max_new_positions_per_day: 2 } }],
    ["cash", {}, { cash: 13_000 }],
    ["single stock cap", { qty: 56 }, {}],
    ["sector cap", {}, { held: [held("NVDA", 32_000, "Information Technology")] }],
  ])("rejects on %s", (name, i, c) => expect(rejectedBy(i, c)).toBe(name));

  it("counts an existing holding towards the 10% cap before anything else could add to it", () => {
    const r = checkOrder(entry({ qty: 30 }), context({ held: [held("AVGO", 6_000, "Information Technology")] }));
    expect(r.ok).toBe(false);
  });

  it("gives a plain reason", () => {
    expect(checkOrder(entry({ score: 40 }), context()).reason).toBe("Score 40 is below the 55 needed");
  });
});

describe("order gate, exits", () => {
  const exit = { side: "exit", symbol: "AVGO", qty: 10 } as const;
  it("still passes when trading is off, paused or killed", () => {
    expect(checkOrder(exit, context({ tradingEnabled: false, killSwitch: true, equity: 80_000 })).ok).toBe(true);
  });
  it("is blocked when the market is closed, or off the paper account", () => {
    expect(checkOrder(exit, context({ session: at("2026-12-15", "18:00") })).rejectedBy).toBe("market hours");
    expect(checkOrder(exit, context({ baseUrl: "https://api.alpaca.markets" })).rejectedBy).toBe("paper account");
  });
});
