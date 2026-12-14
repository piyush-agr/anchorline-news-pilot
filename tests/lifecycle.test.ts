import { beforeEach, describe, expect, it, vi } from "vitest";
import { BASE_RULES, TARGET_OF_CAP } from "@/config";
import { limitsFor } from "@/engine/pace";
import type { Ctx } from "@/jobs/context";
import { manageExits, placeEntries, syncTrades } from "@/jobs/orders";
import type { Trade } from "@/lib/types";
import { at, calendar } from "./helpers";
import { FakeBroker, fakeDb } from "./fakes";

let tables: Record<string, Record<string, any>[]>;
vi.mock("@/adapters/db", () => ({
  db: () => fakeDb(tables),
  must: async (q: PromiseLike<{ data: unknown }>) => (await q).data,
  note: async () => undefined,
}));
vi.mock("@/adapters/alpaca", async (real) => ({ ...(await real<object>()), wait: async () => undefined }));

let broker: FakeBroker;
let c: Ctx;

const candidate = (over: object = {}) => ({
  id: 1, cluster_id: 1, kind: "entry", symbol: "AVGO", event_type: "guidance_raise", confidence: 85, score: 72, source_id: "sec_edgar", source_trust: 0.85,
  reason: "Raised full-year revenue guidance to $14.2bn from $13.8bn.", evidence_quote: "raised guidance", headline: "Guidance raised", news_url: "https://www.sec.gov/x",
  news_published_at: new Date().toISOString(), decision: "planned", rejected_by: null, horizon_days: 3, ...over,
});

beforeEach(() => {
  process.env.ALPACA_BASE_URL = "https://paper-api.alpaca.markets";
  process.env.DRY_RUN = "false";
  process.env.TRADING_ENABLED = "true";
  tables = { candidates: [candidate()], news_clusters: [{ id: 1, links: [] }], config_state: [{ id: 1 }] };
  broker = new FakeBroker();
  broker.price.set("AVGO", 100).set("SPY", 600).set("XOM", 100);
  c = {
    now: new Date(), broker: broker.asAlpaca(), calendar, session: at("2026-12-15", "11:00"),
    account: { equity: 100_000, last_equity: 100_000, cash: 100_000, status: "ACTIVE", multiplier: "1", shorting_enabled: false },
    state: { go_live_at: null, kill_switch: false, kill_reason: null, pause_day: null, pace_stage: 0, pace_note: null, start_equity: 100_000, start_spy: 600 },
    rules: BASE_RULES, emailed: new Set(), limits: limitsFor(BASE_RULES, new Set(), 0, TARGET_OF_CAP), pace: { stage: 0, projection: 0, note: "" },
    trades: [], spy: 600, errors: [], counts: {},
  };
});

const trade = () => c.trades[0] as Trade;
const tick = async () => {
  c.account = await broker.account();
  await syncTrades(c);
  await manageExits(c);
};
const legs = () => broker.active("AVGO").map((o) => [o.type, Number(o.qty), Number(o.stop_price ?? o.limit_price)]);
/** Entry date is written by the clock, so pin it to the simulated day. */
const enteredOn = (day: string) => Object.assign(trade(), { entry_at: `${day}T16:00:00Z` });

describe("a trade from news to sale", () => {
  it("buys once, with a stop and target set from the real fill", async () => {
    await placeEntries(c);
    expect(c.errors).toEqual([]);
    expect(trade()).toMatchObject({ code: "ANC-T01", status: "open", qty: 94, entry_price: 100, stop_price: 95, target_price: 110 });
    expect(broker.orders_[0]!.client_order_id).toBe("ANC-T01-entry");
    expect(legs()).toEqual([["limit", 94, 110], ["stop", 94, 95]]);
    expect(tables.candidates![0]!.decision).toBe("traded");
  });

  it("closes on the target and records the result", async () => {
    await placeEntries(c);
    broker.move("AVGO", 111);
    await tick();
    expect(trade()).toMatchObject({ status: "closed", exit_reason: "target", pnl_pct: 11, excess_pct: 11 });
  });

  it("raises the stop as the price climbs, then sells on the fall", async () => {
    await placeEntries(c);
    broker.move("AVGO", 108);
    await tick();
    // At $108 the holding passed 10% of the portfolio, so it was also trimmed to 88 shares.
    expect(legs()).toContainEqual(["stop", 88, 103.68]);
    expect(broker.orders_.some((o) => o.client_order_id.startsWith("ANC-T01-stop"))).toBe(true);
    broker.move("AVGO", 103);
    await tick();
    expect(trade()).toMatchObject({ status: "closed", exit_reason: "trail" });
  });

  it("sells at 3:40 pm on day 3, cancelling the stop and target first", async () => {
    await placeEntries(c);
    enteredOn("2026-12-15");
    c.session = at("2026-12-17", "15:40");
    await tick();
    expect(c.errors).toEqual([]);
    expect(trade()).toMatchObject({ status: "closed", exit_reason: "time" });
    expect(broker.qty.get("AVGO")).toBe(0);
    expect(broker.active("AVGO")).toEqual([]);
  });

  it("protects a partly filled entry", async () => {
    broker.partial = 40;
    await placeEntries(c);
    expect(trade().status).toBe("pending");
    Object.assign(trade(), { submitted_at: new Date(Date.now() - 6 * 60_000).toISOString() });
    await tick();
    expect(trade()).toMatchObject({ status: "open", qty: 40 });
    expect(legs()).toEqual([["limit", 40, 110], ["stop", 40, 95]]);
  });

  it("cancels an entry nobody sold us after five minutes", async () => {
    const submit = broker.submit;
    broker.submit = async (b) => {
      broker.price.set("AVGO", 102);
      return submit(b);
    };
    await placeEntries(c);
    Object.assign(trade(), { submitted_at: new Date(Date.now() - 6 * 60_000).toISOString() });
    await tick();
    expect(trade().status).toBe("not_filled");
    expect(tables.candidates![0]!.rejected_by).toBe("not filled");
  });

  it("trims to fit when Karthik halves the cap, and stays protected", async () => {
    await placeEntries(c);
    c.rules = { ...BASE_RULES, max_position_pct: 5 };
    await tick();
    expect(c.errors).toEqual([]);
    expect(broker.qty.get("AVGO")).toBe(47);
    expect(trade().status).toBe("open");
    expect(legs()).toEqual([["limit", 47, 110], ["stop", 47, 95]]);
    broker.move("AVGO", 94);
    await tick();
    expect(trade()).toMatchObject({ status: "closed", exit_reason: "stop" });
  });

  it("sells early on bad news", async () => {
    await placeEntries(c);
    tables.candidates!.push({ id: 2, symbol: "AVGO", decision: "exit_planned", reason: "Cut its forecast." });
    await tick();
    expect(trade()).toMatchObject({ status: "closed", exit_reason: "news_exit" });
  });

  it("sells everything at the kill line and buys nothing after", async () => {
    await placeEntries(c);
    broker.cash -= 13_000;
    await tick();
    expect(trade()).toMatchObject({ status: "closed", exit_reason: "kill" });
    tables.candidates!.push(candidate({ id: 3, symbol: "XOM" }));
    await placeEntries(c);
    expect(c.trades).toHaveLength(1);
  });

  it("sends nothing in a dry run", async () => {
    process.env.DRY_RUN = "true";
    await placeEntries(c);
    expect(broker.orders_).toEqual([]);
    expect(tables.candidates![0]!.decision).toBe("would_buy");
  });
});
