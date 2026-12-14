import type { TradeView } from "@/lib/dashboard";
import { pct, usd } from "@/lib/format";

const IST = "Asia/Kolkata";

export const dayName = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { timeZone: "America/New_York", weekday: "short", day: "numeric", month: "short" }).replace(",", "");

/** India time, since every reader is in Coimbatore. */
export const when = (iso: string, part: "full" | "time" = "full") => {
  const d = new Date(iso);
  const time = d.toLocaleTimeString("en-US", { timeZone: IST, hour: "numeric", minute: "2-digit" }).toLowerCase();
  return part === "time" ? time : `${d.toLocaleDateString("en-GB", { timeZone: IST, weekday: "short", day: "numeric", month: "short" }).replace(",", "")}, ${time}`;
};

/** A gain or loss: sign, arrow and colour together, so no one signal carries the meaning alone. */
export function Change({ value, text, digits = 1, className = "" }: { value: number; text?: string; digits?: number; className?: string }) {
  const r = Number(value.toFixed(digits));
  const tone = r > 0 ? "text-gain" : r < 0 ? "text-loss" : "text-slate";
  return <span className={`num whitespace-nowrap ${tone} ${className}`}><span aria-hidden>{r > 0 ? "↑ " : r < 0 ? "↓ " : ""}</span>{text ?? pct(value, digits)}</span>;
}

export const EXIT_WORDS: Record<string, string> = {
  target: "Reached its profit target", stop: "Reached its stop loss", trail: "Fell back to its raised stop", time: "Held for the longest time allowed",
  news_exit: "Sold early on bad news", kill: "Sold when trading stopped", friday_close: "Sold at the end of the pilot", trim: "Sold to stay inside the limit", rule_change: "Sold after a rule change",
};

const AFTER: Record<string, string> = {
  earnings_beat_and_raise: "after it beat expectations and raised its forecast", guidance_raise: "after it raised its forecast", acquisition_target: "after it agreed to be bought",
  buyback_large: "after it announced a large share buyback", special_dividend: "after it announced a special dividend", fda_approval_or_positive_trial: "after good news on one of its drugs",
  major_contract: "after it won a major contract", index_inclusion: "after it was added to a major index", analyst_upgrade: "after an analyst upgrade",
};

export function plainTrade(t: TradeView): string {
  const bought = `Bought ${t.company} ${AFTER[t.eventType] ?? "on company news"}.`;
  if (t.status !== "closed") return `${bought} Still held.`;
  const days = t.entryAt && t.exitAt ? Math.round((new Date(t.exitAt).getTime() - new Date(t.entryAt).getTime()) / 86_400_000) : 0;
  return `${bought} Sold ${days < 1 ? "the same day" : days === 1 ? "a day later" : `${days} days later`}, ${pct(t.pnlPct ?? 0)}${t.spyPct === null ? "" : ` while the S&P 500 moved ${pct(t.spyPct)}`}.`;
}

export const money = (v: number) => usd(v, Math.abs(v) >= 1000 ? 0 : 2);

export function NotReady({ what }: { what: string }) {
  return (
    <main className="mx-auto max-w-[640px] px-6 py-24">
      <h1 className="text-28 font-semibold">{what}</h1>
      <p className="mt-3 text-17 text-slate">The database did not answer. Trading does not depend on this page. Reload in a minute to try again.</p>
    </main>
  );
}
