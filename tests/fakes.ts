import type { AlpacaOrder, Alpaca } from "@/adapters/alpaca";
import { AlpacaError } from "@/adapters/alpaca";

type Row = Record<string, any>;

/** Just enough of the Supabase query builder to run the order code in memory. */
export function fakeDb(tables: Record<string, Row[]>) {
  const from = (name: string) => {
    const rows = (tables[name] ??= []);
    const tests: ((r: Row) => boolean)[] = [];
    let op: { kind: "select" | "insert" | "update"; value?: Row | Row[]; key?: string } = { kind: "select" };
    let one = false;
    const run = () => {
      if (op.kind === "insert") {
        const added = [op.value!].flat().map((v) => {
          const old = op.key && rows.find((r) => r[op.key!] === v[op.key!]);
          if (old) return Object.assign(old, v);
          const id = rows.length + 1;
          const row = name === "trades"
            ? { id, code: `ANC-T${String(id).padStart(2, "0")}`, status: "pending", submitted_at: new Date().toISOString(), order_seq: 0, trailing: false, legs_set: false, stop_price: null, target_price: null, high_water: null, last_price: null, exit_intent: null, exit_note: null, spy_entry: null, ...v }
            : { id, ...v };
          rows.push(row);
          return row;
        });
        return { data: one ? { ...added[0] } : added, error: null };
      }
      const hit = rows.filter((r) => tests.every((t) => t(r)));
      if (op.kind === "update") hit.forEach((r) => Object.assign(r, op.value));
      return { data: one ? hit[0] : hit.map((r) => ({ ...r })), error: null };
    };
    const q: Row = {
      select: () => q, order: () => q, limit: () => q, or: () => q,
      single: () => ((one = true), q),
      insert: (value: Row) => ((op = { kind: "insert", value }), q),
      upsert: (value: Row[]) => ((op = { kind: "insert", value, key: "alpaca_id" }), q),
      update: (value: Row) => ((op = { kind: "update", value }), q),
      eq: (k: string, v: unknown) => (tests.push((r) => r[k] === v), q),
      in: (k: string, v: unknown[]) => (tests.push((r) => v.includes(r[k])), q),
      gte: (k: string, v: string) => (tests.push((r) => r[k] >= v), q),
      then: (ok: (v: unknown) => unknown, bad: (e: unknown) => unknown) => Promise.resolve().then(run).then(ok, bad),
    };
    return q;
  };
  return { from };
}

/** A paper broker that follows Alpaca's documented bracket and OCO rules. */
export class FakeBroker {
  orders_: AlpacaOrder[] = [];
  qty = new Map<string, number>();
  price = new Map<string, number>();
  cash = 100_000;
  /** When set, entries fill only this many shares. */
  partial: number | null = null;
  private n = 0;

  private make(b: Row): AlpacaOrder {
    const o = {
      id: `o${++this.n}`, client_order_id: b.client_order_id ?? `auto-${this.n}`, symbol: b.symbol, side: b.side, type: b.type, order_class: b.order_class ?? "",
      status: "new", qty: b.qty, filled_qty: "0", filled_avg_price: null, limit_price: b.limit_price ?? null, stop_price: b.stop_price ?? null,
      submitted_at: new Date().toISOString(), filled_at: null, legs: null,
    } as AlpacaOrder;
    this.orders_.push(o);
    return o;
  }

  private fill(o: AlpacaOrder, qty: number, price: number) {
    o.filled_qty = String(qty);
    o.filled_avg_price = String(price);
    o.filled_at = new Date().toISOString();
    o.status = qty === Number(o.qty) ? "filled" : "partially_filled";
    const sign = o.side === "buy" ? 1 : -1;
    this.qty.set(o.symbol, (this.qty.get(o.symbol) ?? 0) + sign * qty);
    this.cash -= sign * qty * price;
  }

  active = (symbol: string) => this.orders_.filter((o) => o.symbol === symbol && o.side === "sell" && ["new", "held"].includes(o.status));

  private legs(b: Row, qty: string) {
    const base = { symbol: b.symbol, qty, side: "sell" };
    this.make({ ...base, type: "limit", limit_price: b.take_profit.limit_price, client_order_id: b.order_class === "oco" ? b.client_order_id : undefined });
    this.make({ ...base, type: "stop", stop_price: b.stop_loss.stop_price }).status = "held";
  }

  submit = async (b: Row): Promise<AlpacaOrder> => {
    const price = this.price.get(b.symbol)!;
    if (b.side === "sell") {
      const reserved = this.active(b.symbol).length ? this.qty.get(b.symbol)! : 0;
      if (Number(b.qty) > (this.qty.get(b.symbol) ?? 0) - reserved) throw new AlpacaError(403, "insufficient qty available for order");
      if (b.order_class === "oco") {
        this.legs(b, b.qty);
        return this.orders_.at(-2)!;
      }
      const o = this.make(b);
      this.fill(o, Number(b.qty), price);
      return o;
    }
    const o = this.make(b);
    if (Number(b.limit_price) >= price) {
      this.fill(o, this.partial ?? Number(b.qty), price);
      if (!this.partial) this.legs(b, b.qty);
    }
    return o;
  };

  /** Moves the price and triggers any stop or target it reaches. */
  move(symbol: string, price: number) {
    this.price.set(symbol, price);
    for (const o of this.active(symbol)) {
      if (!["new", "held"].includes(o.status)) continue;
      if ((o.type === "limit" && price >= Number(o.limit_price)) || (o.type === "stop" && price <= Number(o.stop_price))) {
        this.fill(o, Number(o.qty), price);
        this.active(symbol).forEach((x) => (x.status = "canceled"));
      }
    }
  }

  order = async (id: string) => this.orders_.find((o) => o.id === id)!;
  orders = async (q: { status: string; symbol?: string }) =>
    this.orders_.filter((o) => (!q.symbol || o.symbol === q.symbol) && (q.status === "all" || ["new", "held", "partially_filled"].includes(o.status)));
  replace = async (id: string, b: Row) => {
    const old = await this.order(id);
    const next = this.make({ ...old, ...b });
    next.status = old.status;
    old.status = "replaced";
    return next;
  };
  cancel = async (id: string) => {
    const o = await this.order(id);
    if (o.side === "sell") this.active(o.symbol).forEach((x) => (x.status = "canceled"));
    else if (["new", "partially_filled"].includes(o.status)) o.status = "canceled";
  };
  positionQty = async (s: string) => this.qty.get(s) ?? 0;
  positions = async () => [...this.qty].filter(([, q]) => q).map(([symbol, q]) => ({ symbol, qty: String(q), avg_entry_price: "0", current_price: "0", market_value: "0" }));
  equity = () => this.cash + [...this.qty].reduce((a, [s, q]) => a + q * this.price.get(s)!, 0);
  account = async () => ({ equity: this.equity(), last_equity: 100_000, cash: this.cash, status: "ACTIVE", multiplier: "1", shorting_enabled: false });
  snapshots = async (symbols: string[]) => Object.fromEntries(symbols.map((s) => [s, { latestTrade: { p: this.price.get(s)!, t: "" }, latestQuote: { ap: this.price.get(s)!, bp: 0, t: "" } }]));
  priceAt = async (s: string) => this.price.get(s) ?? null;

  asAlpaca = () => this as unknown as Alpaca;
}
