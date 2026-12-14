import file from "../../data/universe.json";
import { normaliseName } from "@/engine/news";

export interface Member { symbol: string; name: string; sector: string; cik: number; index: string[]; price?: number; dollarVolume?: number; eligible?: boolean }

const members = file.members as Member[];

export const universe = new Map(members.map((m) => [m.symbol, m]));
// Some companies list two share classes. The first one listed is used for news found by company rather than ticker.
export const universeByCik = new Map([...members].reverse().map((m) => [m.cik, m]));
export const universeByName = new Map([...members].reverse().map((m) => [normaliseName(m.name), m]));
export const isEligible = (symbol: string) => {
  const m = universe.get(symbol);
  return !!m && m.eligible !== false;
};
