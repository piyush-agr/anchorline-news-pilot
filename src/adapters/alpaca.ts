import { DATA_URL } from "@/config";
import { env } from "@/lib/env";
import type { TradingDay } from "@/lib/time";

export interface Account { equity: number; last_equity: number; cash: number; status: string; multiplier: string; shorting_enabled: boolean }

export interface AlpacaOrder {
  id: string; client_order_id: string; symbol: string; side: "buy" | "sell"; type: string; order_class: string; status: string;
  qty: string | null; filled_qty: string; filled_avg_price: string | null; limit_price: string | null; stop_price: string | null;
  submitted_at: string; filled_at: string | null; legs: AlpacaOrder[] | null;
}

export interface AlpacaPosition { symbol: string; qty: string; avg_entry_price: string; current_price: string; market_value: string }

export interface AlpacaNews { id: number; headline: string; summary: string; content: string; symbols: string[]; url: string; created_at: string; source: string }

export interface Snapshot {
  latestTrade?: { p: number; t: string };
  latestQuote?: { ap: number; bp: number; t: string };
  dailyBar?: { o: number; c: number; v: number };
  prevDailyBar?: { c: number; v: number };
}

export class AlpacaError extends Error {
  constructor(readonly status: number, message: string) {
    super(`Alpaca ${status}: ${message}`);
  }
}

export interface Keys { key: string; secret: string }

export function alpaca(keys: Keys = { key: env.alpacaKey, secret: env.alpacaSecret }) {
  async function call<T>(method: string, url: string, body?: unknown, tries = 3): Promise<T> {
    for (let i = 1; ; i++) {
      const res = await fetch(url, {
        method,
        headers: { "APCA-API-KEY-ID": keys.key, "APCA-API-SECRET-KEY": keys.secret, "Content-Type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
        cache: "no-store",
        signal: AbortSignal.timeout(20_000),
      });
      if (res.ok) return (res.status === 204 ? undefined : await res.json()) as T;
      const text = await res.text();
      // Orders are not retried here: a timed-out order may have been accepted.
      if (i < tries && method === "GET" && (res.status === 429 || res.status >= 500)) {
        await wait(i * 1500);
        continue;
      }
      throw new AlpacaError(res.status, text.slice(0, 300));
    }
  }

  const trade = <T>(method: string, path: string, body?: unknown) => call<T>(method, `${env.alpacaUrl}${path}`, body);
  const data = <T>(path: string) => call<T>("GET", `${DATA_URL}${path}`);

  return {
    async account(): Promise<Account> {
      const a = await trade<Record<string, string | boolean>>("GET", "/v2/account");
      return {
        equity: Number(a.equity), last_equity: Number(a.last_equity), cash: Number(a.cash),
        status: String(a.status), multiplier: String(a.multiplier), shorting_enabled: Boolean(a.shorting_enabled),
      };
    },
    configuration: () => trade<{ max_margin_multiplier: string; no_shorting: boolean }>("GET", "/v2/account/configurations"),
    setCashOnly: () => trade("PATCH", "/v2/account/configurations", { max_margin_multiplier: "1", no_shorting: true }),
    clock: () => trade<{ is_open: boolean; next_open: string; next_close: string }>("GET", "/v2/clock"),
    calendar: (start: string, end: string) => trade<TradingDay[]>("GET", `/v2/calendar?start=${start}&end=${end}`),
    positions: () => trade<AlpacaPosition[]>("GET", "/v2/positions"),
    async positionQty(symbol: string): Promise<number> {
      try {
        return Number((await trade<AlpacaPosition>("GET", `/v2/positions/${encodeURIComponent(symbol)}`)).qty);
      } catch (e) {
        if (e instanceof AlpacaError && e.status === 404) return 0;
        throw e;
      }
    },
    orders: (q: { status: "open" | "all"; symbol?: string; after?: string }) => {
      const p = new URLSearchParams({ status: q.status, limit: "500", nested: "true", direction: "desc" });
      if (q.symbol) p.set("symbols", q.symbol);
      if (q.after) p.set("after", q.after);
      return trade<AlpacaOrder[]>("GET", `/v2/orders?${p}`);
    },
    order: (id: string) => trade<AlpacaOrder>("GET", `/v2/orders/${id}?nested=true`),
    submit: (body: Record<string, unknown>) => trade<AlpacaOrder>("POST", "/v2/orders", body),
    replace: (id: string, body: Record<string, unknown>) => trade<AlpacaOrder>("PATCH", `/v2/orders/${id}`, body),
    async cancel(id: string): Promise<void> {
      try {
        await trade("DELETE", `/v2/orders/${id}`);
      } catch (e) {
        // 404 and 422 mean the order is already finished, which is what we wanted.
        if (!(e instanceof AlpacaError && (e.status === 404 || e.status === 422))) throw e;
      }
    },

    async snapshots(symbols: string[]): Promise<Record<string, Snapshot>> {
      const out: Record<string, Snapshot> = {};
      for (let i = 0; i < symbols.length; i += 100) {
        Object.assign(out, await data(`/v2/stocks/snapshots?feed=iex&symbols=${symbols.slice(i, i + 100).map(encodeURIComponent).join(",")}`));
      }
      return out;
    },
    async dailyBars(symbols: string[], start: string): Promise<Record<string, { c: number; v: number; t: string }[]>> {
      const out: Record<string, { c: number; v: number; t: string }[]> = {};
      const end = new Date(Date.now() - 16 * 60_000).toISOString();
      for (let i = 0; i < symbols.length; i += 100) {
        let token = "";
        do {
          const r = await data<{ bars: typeof out; next_page_token: string | null }>(
            `/v2/stocks/bars?timeframe=1Day&feed=sip&limit=10000&start=${start}&end=${end}&symbols=${symbols.slice(i, i + 100).map(encodeURIComponent).join(",")}${token && `&page_token=${token}`}`);
          for (const [s, b] of Object.entries(r.bars)) (out[s] ??= []).push(...b);
          token = r.next_page_token ?? "";
        } while (token);
      }
      return out;
    },
    /** Last traded price at a past moment. Full-market data is free once 15 minutes old; before that, one exchange only. */
    async priceAt(symbol: string, at: Date): Promise<number | null> {
      const recent = Date.now() - at.getTime() < 16 * 60_000;
      const start = new Date(at.getTime() - 4 * 86_400_000).toISOString();
      for (const feed of recent ? ["iex"] : ["sip", "iex"]) {
        const r = await data<{ bars: { c: number }[] | null }>(
          `/v2/stocks/${encodeURIComponent(symbol)}/bars?timeframe=1Min&feed=${feed}&sort=desc&limit=1&start=${start}&end=${at.toISOString()}`);
        if (r.bars?.[0]) return r.bars[0].c;
      }
      return null;
    },
    async news(since: Date): Promise<AlpacaNews[]> {
      const out: AlpacaNews[] = [];
      let token = "";
      for (let page = 0; page < 15; page++) {
        const r = await data<{ news: AlpacaNews[]; next_page_token: string | null }>(
          `/v1beta1/news?start=${since.toISOString()}&limit=50&sort=desc&include_content=true&exclude_contentless=true${token && `&page_token=${encodeURIComponent(token)}`}`);
        out.push(...r.news);
        if (!r.next_page_token) break;
        token = r.next_page_token;
      }
      return out;
    },
  };
}

export type Alpaca = ReturnType<typeof alpaca>;
export const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
export const flatten = (orders: AlpacaOrder[]): AlpacaOrder[] => [...new Map(orders.flatMap((o) => [o, ...(o.legs ?? [])]).map((o) => [o.id, o])).values()];
export const isActive = (o: AlpacaOrder) => ["new", "held", "accepted", "pending_new", "partially_filled", "accepted_for_bidding", "pending_replace"].includes(o.status);
