import { FULL_SIZE_TRUST } from "@/config";

export interface SizeInput {
  equity: number;
  cash: number;
  price: number;
  trust: number;
  targetPct: number;
  maxPositionPct: number;
  cashReservePct: number;
  existingValue?: number;
}

/** Whole shares. Less trusted sources get a smaller position. */
export function sizeShares(i: SizeInput): number {
  const want = i.equity * (i.targetPct / 100) * Math.min(1, i.trust / FULL_SIZE_TRUST);
  const capRoom = i.equity * (i.maxPositionPct / 100) - (i.existingValue ?? 0);
  const cashRoom = i.cash - i.equity * (i.cashReservePct / 100);
  // The tiny addition undoes floating-point loss (7600 / 100 must be 76, not 75).
  return Math.max(0, Math.floor(Math.min(want, capRoom, cashRoom) / i.price + 1e-9));
}
