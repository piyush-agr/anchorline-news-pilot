"use client";

import { AnimatePresence } from "motion/react";
import { useCallback, useMemo, useState } from "react";
import type { Dashboard, TradeView } from "@/lib/dashboard";
import { pct, signedUsd, usd } from "@/lib/format";
import { Chart, ChartKey } from "./chart";
import { Toasts, useLive } from "./live";
import { Roll } from "./roll";
import { TradeSheet } from "./trade-sheet";
import { Change, dayName, plainTrade, when } from "./words";

const upDown = (v: number) => (Math.abs(v) < 0.05 ? "level" : `${v > 0 ? "up" : "down"} ${Math.abs(v).toFixed(1)}%`);
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export function Anand({ initial }: { initial: Dashboard }) {
  const { data: d, toasts } = useLive(initial);
  const [openId, setOpenId] = useState<number | null>(null);
  const shut = useCallback(() => setOpenId(null), []);
  const s = d.summary;
  const closed = d.trades.filter((t) => t.status === "closed");
  const ranked = [...closed].sort((a, b) => (b.pnlPct ?? 0) - (a.pnlPct ?? 0));
  const best = ranked[0];
  const worst = ranked.length > 1 ? ranked.at(-1) : undefined;
  const wins = closed.filter((t) => (t.pnl ?? 0) > 0).length;
  const chosen = d.trades.find((t) => t.id === openId);

  const { drop, days } = useMemo(() => {
    let peak = d.summary.start;
    let worstDrop = 0;
    for (const p of d.curve) {
      peak = Math.max(peak, p.value);
      worstDrop = Math.max(worstDrop, ((peak - p.value) / peak) * 100);
    }
    const ends = new Map<string, Dashboard["curve"][number]>();
    d.curve.forEach((p) => ends.set(dayName(p.t), p));
    let before = { port: 0, spy: 0 };
    const list = [...ends].map(([day, p]) => {
      const row = {
        day, value: p.value, change: ((1 + p.port / 100) / (1 + before.port / 100) - 1) * 100, spy: ((1 + p.spy / 100) / (1 + before.spy / 100) - 1) * 100,
        bought: d.trades.filter((t) => t.entryAt && dayName(t.entryAt) === day).length, sold: d.trades.filter((t) => t.exitAt && dayName(t.exitAt) === day).length,
      };
      before = p;
      return row;
    });
    return { drop: worstDrop, days: list.reverse() };
  }, [d]);

  const versus = useMemo(() => {
    const own = new Map<string, number>();
    d.curve.forEach((p) => own.set(dayName(p.t), p.port));
    const rows = d.anand.map((a) => ({ t: `${a.day}T21:00:00Z`, port: own.get(dayName(`${a.day}T17:00:00Z`)) ?? 0, spy: ((a.value - s.start) / s.start) * 100, value: 0 }));
    return rows.length && d.goLiveAt ? [{ t: d.goLiveAt, port: 0, spy: 0, value: 0 }, ...rows] : [];
  }, [d, s.start]);
  const yours = versus.at(-1)?.spy ?? 0;
  const ours = versus.at(-1)?.port ?? 0;
  const worstDay = [...d.anand].sort((a, b) => (a.pct ?? 0) - (b.pct ?? 0))[0];
  const mattered = [...closed].sort((a, b) => Math.abs(b.pnl ?? 0) - Math.abs(a.pnl ?? 0)).slice(0, 3);

  const fact = (name: string, value: React.ReactNode, t?: TradeView) => (
    <div>
      <dt className="text-15 text-slate">{name}</dt>
      <dd className="num text-21 font-medium">{value}</dd>
      {t && <dd><button type="button" className="link text-15" onClick={() => setOpenId(t.id)}>{t.company}</button></dd>}
    </div>
  );

  return (
    <>
      <main className="mx-auto max-w-[1040px] px-5 pb-24 sm:px-6" inert={!!chosen}>
        <h1 className="mt-8 max-w-[22ch] text-40 font-semibold tracking-[-0.02em]">
          {d.live ? `${capital(upDown(s.returnPct))} this week. The S&P 500 is ${upDown(s.spyPct)}.` : "Trading has not started yet."}
        </h1>
        <p className="mt-6 text-64 font-semibold tracking-[-0.04em]"><Roll value={usd(s.equity, 0)} /></p>
        <p className="mt-1 text-17 text-slate">Portfolio value, from {usd(s.start, 0)} at the start</p>

        <dl className="mt-10 grid grid-cols-2 gap-x-6 gap-y-7 border-t border-mist pt-6 md:grid-cols-3">
          {fact("Against the S&P 500", <Change value={s.returnPct - s.spyPct} text={`${pct(s.returnPct - s.spyPct, 2).replace("%", "")} points`} digits={2} />)}
          {fact("Completed trades", `${s.completed} of ${s.target} needed`)}
          {fact("Trades that made money", closed.length ? `${wins} of ${closed.length}` : "None completed yet")}
          {fact("Best trade", best ? <Change value={best.pnlPct ?? 0} /> : "None yet", best)}
          {fact("Worst trade", worst ? <Change value={worst.pnlPct ?? 0} /> : "None yet", worst)}
          {fact("Biggest drop from a peak", drop ? <span className="text-loss"><span aria-hidden>↓ </span>−{drop.toFixed(1)}%</span> : "None")}
        </dl>

        <section className="mt-14">
          <h2 className="text-28 font-semibold">Your approach and the pilot&apos;s</h2>
          <p className="mt-2 max-w-[70ch] text-17">
            {versus.length
              ? `Putting everything into the top-scored stock each day, and selling at the close, would be ${upDown(yours)}. The pilot is ${upDown(ours)}. ${yours > ours ? "Your way is ahead so far" : "The pilot is ahead so far"}, and ${worstDay?.symbol && (worstDay.pct ?? 0) < 0 ? `its worst day, all in ${worstDay.symbol}, moved the whole portfolio ${pct(worstDay.pct!)}; under the pilot's rules one stock can be at most ${d.guardrails[0]!.limit}% of it` : `every day of it rides on a single stock, where the pilot never puts more than ${d.guardrails[0]!.limit}%`}.`
              : "From the first trading day, this compares the pilot with putting everything into the single top-scored stock each day and selling at the close. The first figure is worked out at 2:45 am India time."}
          </p>
          {versus.length > 1 && (
            <div className="mt-4 rounded-[12px] border border-mist bg-white p-4">
              <ChartKey point={versus.at(-1) ?? null} names={["The pilot", "Your approach"]} />
              <div className="mt-3"><Chart points={versus} height={260} names={["The pilot", "Your approach"]} /></div>
              <p className="mt-2 text-13 text-slate">Your approach is a calculation. No orders are placed for it.</p>
            </div>
          )}
        </section>

        <section className="mt-14">
          <h2 className="text-28 font-semibold">The decisions that mattered most</h2>
          {mattered.length ? (
            <ul className="mt-3 border-y border-mist">
              {mattered.map((t) => (
                <li key={t.id} className="border-t border-mist first:border-t-0">
                  <button type="button" onClick={() => setOpenId(t.id)} className="flex w-full flex-wrap justify-between gap-x-6 py-3.5 text-left text-17"><span className="max-w-[70ch]">{plainTrade(t)}</span><Change value={t.pnl ?? 0} text={signedUsd(t.pnl ?? 0)} className="font-medium" /></button>
                </li>
              ))}
            </ul>
          ) : <p className="mt-2 text-17 text-slate">The three trades that moved the result most appear here once trades complete. The next news check is {when(d.system.nextCycle)}.</p>}
        </section>

        <section className="mt-14">
          <h2 className="text-28 font-semibold">Day by day</h2>
          {days.length ? (
            <div className="mt-3 overflow-x-auto">
              <table className="num w-full text-left text-17">
                <thead className="text-15 text-slate"><tr>{["Day", "Value", "Change", "S&P 500", "Bought", "Sold"].map((h) => <th key={h} className="pb-2 pr-4 font-normal">{h}</th>)}</tr></thead>
                <tbody>{days.map((x) => <tr key={x.day} className="border-t border-mist"><td className="whitespace-nowrap py-2.5 pr-4">{x.day}</td><td className="pr-4">{usd(x.value, 0)}</td><td className="pr-4"><Change value={x.change} digits={2} /></td><td className="pr-4"><Change value={x.spy} digits={2} /></td><td className="pr-4">{x.bought}</td><td>{x.sold}</td></tr>)}</tbody>
              </table>
            </div>
          ) : <p className="mt-2 text-17 text-slate">Each trading day gets a line here, starting with the first.</p>}
        </section>
      </main>
      <AnimatePresence>{chosen && <TradeSheet key="sheet" trade={chosen} origin="anand" onClose={shut} />}</AnimatePresence>
      <Toasts items={toasts} />
    </>
  );
}
