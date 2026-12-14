"use client";

import { useMemo, useState } from "react";
import type { Dashboard } from "@/lib/dashboard";
import { pct, signedUsd, usd } from "@/lib/format";
import { Chart, ChartKey, type Point } from "./chart";
import { Glass } from "./glass";
import { Toasts, useLive } from "./live";
import { Roll } from "./roll";
import { Change, dayName, money, plainTrade, when } from "./words";

const Title = ({ children }: { children: React.ReactNode }) => <h2 className="text-21 font-semibold">{children}</h2>;

export function Family({ initial }: { initial: Dashboard }) {
  const { data: d, toasts } = useLive(initial);
  const [id, setId] = useState(initial.families[0]!.id);
  const [scrub, setScrub] = useState<Point | null>(null);
  const family = d.families.find((f) => f.id === id)!;
  const slice = family.share / 100;
  const value = d.summary.equity * slice;
  const change = (d.summary.equity - d.summary.start) * slice;
  const direction = Math.round(change) === 0 ? "level" : change > 0 ? "up" : "down";
  const spy = d.summary.spyPct;
  const since = d.goLiveAt ? dayName(d.goLiveAt).split(" ")[0] : null;
  const held = d.trades.filter((t) => t.status === "open" || t.status === "closing");
  const points = useMemo(() => d.curve.map((p) => ({ ...p, value: p.value * slice })), [d.curve, slice]);
  const [stock, sector, cash, today, total] = d.guardrails;
  const ok = (good: boolean) => (good ? "Inside the limit now" : "At the limit now");

  return (
    <main className="mx-auto max-w-[480px] px-5 pb-24">
      <div className="sticky top-2 z-20">
        <Glass radius={16} tint={0.66} className="px-4 py-2">
          <label className="flex items-center justify-between gap-3 text-15 text-slate">
            Family
            <select value={id} onChange={(e) => setId(Number(e.target.value))} className="min-w-0 flex-1 rounded-[8px] bg-transparent py-1.5 text-right font-medium text-ink">
              {d.families.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
            </select>
          </label>
        </Glass>
      </div>

      <h1 className="mt-8 text-21 font-semibold">{family.name}</h1>
      <p className="text-15 text-slate">Your share is {family.share}% of the pilot portfolio</p>
      <p className="mt-3 text-64 font-semibold tracking-[-0.04em]"><Roll value={usd(scrub?.value ?? value, 0)} /></p>
      <p className="mt-2 text-17"><Change value={scrub?.port ?? d.summary.returnPct} text={scrub ? pct(scrub.port, 2) : `${signedUsd(change)} (${pct(d.summary.returnPct, 2)})`} digits={2} className="font-medium" />{scrub && <span className="text-slate"> on {when(scrub.t)}</span>}</p>

      <p className="mt-5 text-17">
        {since
          ? <>Your share is {direction === "level" ? "level" : `${direction} ${usd(Math.abs(change), 0)} (${Math.abs(d.summary.returnPct).toFixed(1)}%)`} since {since}. The S&P 500 is {Math.abs(spy) < 0.05 ? "level" : `${spy > 0 ? "up" : "down"} ${Math.abs(spy).toFixed(1)}%`} over the same days.</>
          : <>Trading has not started yet. Your share is its opening value.</>}
      </p>

      {points.length > 1 && (
        <div className="mt-6">
          <ChartKey point={null} names={["Your share", "S&P 500"]} />
          <div className="mt-2 rounded-[12px] border border-mist bg-white p-3"><Chart points={points} height={200} names={["Your share", "S&P 500"]} onScrub={setScrub} /></div>
        </div>
      )}

      <section className="mt-12">
        <Title>What is held for you now</Title>
        {held.length ? (
          <ul className="mt-3 border-y border-mist">
            {held.map((t) => (
              <li key={t.id} className="flex items-baseline justify-between gap-4 border-t border-mist py-3 first:border-t-0">
                <span>{t.company}</span><span className="num text-right font-medium">{money(t.value * slice)} <Change value={t.pnlPct ?? 0} className="ml-2 font-normal" /></span>
              </li>
            ))}
            <li className="flex justify-between border-t border-mist py-3"><span>Cash</span><span className="num font-medium">{money(d.summary.cash * slice)}</span></li>
          </ul>
        ) : <p className="mt-2 text-17 text-slate">Your whole share, {money(d.summary.cash * slice)}, is in cash. Shares appear here when the system buys.</p>}
      </section>

      <section className="mt-12">
        <Title>Latest trades</Title>
        {d.trades.filter((t) => t.entryAt).length
          ? <ul className="mt-3 space-y-4">{d.trades.filter((t) => t.entryAt).slice(0, 6).map((t) => <li key={t.id} className="text-17">{plainTrade(t)} <a className="link whitespace-nowrap text-15" href={t.url} target="_blank" rel="noreferrer">Read the news</a></li>)}</ul>
          : <p className="mt-2 text-17 text-slate">Trades appear here in plain words after the first one. The next news check is {when(d.system.nextCycle)}.</p>}
      </section>

      <section className="mt-12">
        <Title>How your money is protected</Title>
        <dl className="mt-3 space-y-5">
          {[
            [`No single company can be more than ${stock!.limit}% of the portfolio.`, `The largest is ${stock!.value.toFixed(1)}%. ${ok(stock!.value < stock!.limit)}.`],
            [`No industry can be more than ${sector!.limit}%.`, `The largest is ${sector!.value.toFixed(1)}%. ${ok(sector!.value < sector!.limit)}.`],
            [`At least ${cash!.limit}% stays in cash, and nothing is borrowed.`, `Cash is ${cash!.value.toFixed(1)}% now.`],
            [`Buying stops for the day after a ${today!.limit}% fall.`, today!.value > 0 ? `Down ${today!.value.toFixed(1)}% today.` : "Not down today."],
            [`Everything is sold if the portfolio falls ${total!.limit}% from the start.`, total!.value > 0 ? `Down ${total!.value.toFixed(1)}% since the start.` : "Not below the starting value."],
          ].map(([rule, now]) => <div key={rule}><dt className="text-17">{rule}</dt><dd className="num text-15 text-slate">{now}</dd></div>)}
        </dl>
      </section>

      <p className="mt-12 text-15 text-slate">The next report goes to Anchorline at {d.reportTime} India time on the next trading day. This is a practice account with no real money, and the families are fictional.</p>
      <Toasts items={toasts} />
    </main>
  );
}
