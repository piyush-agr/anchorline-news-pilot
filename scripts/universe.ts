// Refreshes price and 20-day dollar volume for every followed company, and marks those too small or too thin to buy.
import { readFileSync, writeFileSync } from "node:fs";
import { alpaca } from "@/adapters/alpaca";
import { MIN_DOLLAR_VOLUME } from "@/config";
import type { Member } from "@/lib/universe";

const path = new URL("../data/universe.json", import.meta.url);
const file = JSON.parse(readFileSync(path, "utf8")) as { asOf: string; members: Member[] };
const bars = await alpaca().dailyBars(file.members.map((m) => m.symbol), new Date(Date.now() - 35 * 86_400_000).toISOString());

const excluded: string[] = [];
for (const m of file.members) {
  const recent = (bars[m.symbol] ?? []).slice(-20);
  m.price = recent.at(-1)?.c ?? 0;
  m.dollarVolume = recent.length ? Math.round(recent.reduce((s, b) => s + b.c * b.v, 0) / recent.length) : 0;
  m.eligible = m.price >= 10 && m.dollarVolume >= MIN_DOLLAR_VOLUME;
  if (!m.eligible) excluded.push(`${m.symbol} $${m.price} $${Math.round(m.dollarVolume / 1e6)}M`);
}
if (excluded.length > file.members.length / 2) throw new Error(`${excluded.length} companies would be excluded, which looks like missing data. Nothing was saved.`);
file.asOf = new Date().toISOString().slice(0, 10);
writeFileSync(path, `${JSON.stringify(file, null, 1)}\n`);
console.log(`${file.members.length - excluded.length} companies can be bought. Excluded: ${excluded.join(", ") || "none"}`);
