import { movePct } from "./score";
import { round } from "@/lib/format";

export interface Fill {
  side: "buy" | "sell";
  type: string | null;
  qty: number;
  price: number;
  at: string;
  clientOrderId: string | null;
}

export interface Closed {
  exitPrice: number;
  exitAt: string;
  pnl: number;
  pnlPct: number;
  lastSell: Fill;
}

/** A trade is complete when its sells add up to its buys. */
export function pairFills(fills: Fill[]): { bought: number; sold: number; entryPrice: number | null; closed: Closed | null } {
  const sum = (side: Fill["side"]) => {
    const f = fills.filter((x) => x.side === side && x.qty > 0);
    const qty = f.reduce((a, x) => a + x.qty, 0);
    return { f, qty, avg: qty ? f.reduce((a, x) => a + x.qty * x.price, 0) / qty : 0 };
  };
  const b = sum("buy");
  const s = sum("sell");
  if (!b.qty || s.qty < b.qty) return { bought: b.qty, sold: s.qty, entryPrice: b.qty ? b.avg : null, closed: null };
  const lastSell = [...s.f].sort((x, y) => x.at.localeCompare(y.at)).at(-1)!;
  return {
    bought: b.qty,
    sold: s.qty,
    entryPrice: b.avg,
    closed: {
      exitPrice: round(s.avg, 4),
      exitAt: lastSell.at,
      pnl: round((s.avg - b.avg) * b.qty),
      pnlPct: round(movePct(b.avg, s.avg), 3),
      lastSell,
    },
  };
}

export function exitReason(intent: string | null, lastSell: Pick<Fill, "type">, trailing: boolean): string {
  if (lastSell.type === "limit") return "target";
  if (lastSell.type === "stop" || lastSell.type === "stop_limit") return trailing ? "trail" : "stop";
  return intent ?? "time";
}
