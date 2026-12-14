"use client";

import { AnimatePresence, LayoutGroup, motion, useReducedMotion } from "motion/react";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { Dashboard, TradeView } from "@/lib/dashboard";
import { pct, plural, signedUsd, usd } from "@/lib/format";
import { Chart, ChartKey, type Point } from "./chart";
import { Glass } from "./glass";
import { Toasts, useLive } from "./live";
import { Roll } from "./roll";
import { Segmented } from "./segmented";
import { TradeSheet } from "./trade-sheet";
import { Change, dayName, EXIT_WORDS, when } from "./words";

const SPRING = { type: "spring", stiffness: 420, damping: 38 } as const;

function Section({ title, note, children, className = "" }: { title: string; note?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={className}>
      <h2 className="text-21 font-semibold">{title}</h2>
      {note && <p className="mt-0.5 max-w-[75ch] text-15 text-slate">{note}</p>}
      <div className="mt-3">{children}</div>
    </section>
  );
}

const Sheet = ({ children, className = "" }: { children: ReactNode; className?: string }) => <div className={`border-y border-mist bg-white sm:rounded-[12px] sm:border ${className}`}>{children}</div>;
const Empty = ({ children }: { children: ReactNode }) => <p className="p-5 text-15 text-slate">{children}</p>;

function Show({ rows, initial, children }: { rows: ReactNode[]; initial: number; children?: ReactNode }) {
  const [all, setAll] = useState(false);
  return (
    <>
      {all ? rows : rows.slice(0, initial)}
      {children}
      {rows.length > initial && (
        <button type="button" onClick={() => setAll(!all)} className="link block w-full border-t border-mist px-5 py-3 text-left text-15">
          {all ? "Show fewer" : `Show all ${rows.length}`}
        </button>
      )}
    </>
  );
}

function Summary({ d, scrub, offline }: { d: Dashboard; scrub: Point | null; offline: boolean }) {
  const [small, setSmall] = useState(false);
  const mark = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const observer = new IntersectionObserver(([e]) => setSmall(!e!.isIntersecting && e!.boundingClientRect.top < 0));
    observer.observe(mark.current!);
    return () => observer.disconnect();
  }, []);
  const s = d.summary;
  const bad = offline ? "This page has lost its connection" : d.system.late[0];
  const status = bad ?? (d.system.lastCycle ? `Checked ${when(d.system.lastCycle, "time")}` : "Waiting for the first check");
  const stat = (name: string, value: ReactNode) => <div><dt className="whitespace-nowrap text-13 text-slate">{name}</dt><dd className="num whitespace-nowrap text-17 font-medium">{value}</dd></div>;
  return (
    <>
      <div ref={mark} aria-hidden className="h-px" />
      {/* The outer box keeps its height while the bar shrinks, so the page under it never jumps. */}
      <div className="pointer-events-none sticky top-2 z-30 min-h-[148px]">
        <Glass radius={24} tint={0.66} className="pointer-events-auto px-5 py-4 sm:px-6">
          <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-3">
            <div>
              <p className="text-13 text-slate">{scrub ? `Portfolio on ${when(scrub.t)}` : "Portfolio value"}</p>
              <p className={`font-semibold tracking-[-0.03em] transition-[font-size] duration-300 motion-reduce:transition-none ${small ? "text-28" : "text-40 sm:text-64"}`}>
                <Roll value={usd(scrub?.value ?? s.equity, 0)} />
              </p>
            </div>
            <dl className="flex flex-wrap gap-x-7 gap-y-2">
              {stat("Since the start", <Change value={scrub?.port ?? s.returnPct} digits={2} />)}
              {stat("S&P 500", <Change value={scrub?.spy ?? s.spyPct} digits={2} />)}
              {stat("Today", <Change value={s.todayPct} text={`${pct(s.todayPct, 2)} (${signedUsd(s.todayUsd)})`} digits={2} />)}
              {stat("Completed trades", <><Roll value={String(s.completed)} /> of {s.target}</>)}
              {stat("Cash", `${s.cashPct.toFixed(0)}%`)}
              {stat("Cost today", usd(s.costToday, 3))}
              {stat("System", (
                <span className={`flex items-center gap-2 ${bad ? "text-loss" : ""}`}>
                  <i aria-hidden className={`size-2 rounded-full ${bad ? "bg-loss" : "bg-gain"}`} />{status}
                </span>
              ))}
            </dl>
          </div>
        </Glass>
        <Banner d={d} />
      </div>
    </>
  );
}

function Banner({ d }: { d: Dashboard }) {
  const text = d.stopped ? `Trading has stopped. ${d.stopped}. Nothing more will be bought.`
    : d.paused ? "Buying is paused until tomorrow because the portfolio fell 5% today. Sales continue."
    : d.buyingPaused ? "New buying is paused on Karthik's instruction. Sales continue."
    : d.live ? null : "Trading has not started yet. The figures show the opening balance.";
  return (
    <AnimatePresence>
      {text && (
        <motion.div initial={{ y: -40 }} animate={{ y: 0 }} exit={{ y: -40, opacity: 0 }} transition={SPRING} className="pointer-events-auto relative -z-10 mt-2">
          <Glass radius={14} tint={0.75} className={`px-5 py-2.5 text-15 font-medium ${d.stopped ? "text-loss" : ""}`}><p role="status">{text}</p></Glass>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

function Guardrail({ g, order }: { g: Dashboard["guardrails"][number]; order: number }) {
  const still = useReducedMotion();
  // The limit sits four-fifths along the bar, so there is room to see a breach.
  const max = g.floor ? 100 : g.limit * 1.25;
  const near = g.floor ? g.value < g.limit * 1.2 : g.value > g.limit * 0.8;
  const over = g.floor ? g.value < g.limit * 0.98 : g.value >= g.limit;
  const tone = over ? "bg-loss" : near ? "bg-amber" : "bg-teal";
  return (
    <li>
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-15 font-medium">{g.name}</span>
        <span className="num whitespace-nowrap text-15">{g.value.toFixed(1)}%<span className="ml-2 text-slate">{g.floor ? "minimum" : "limit"} {g.limit}%</span></span>
      </div>
      <div className="relative mt-1.5 h-2 rounded-full bg-mist" role="img" aria-label={`${g.name} ${g.value.toFixed(1)}%, ${g.floor ? "minimum" : "limit"} ${g.limit}%${over ? ", at the limit" : near ? ", close to the limit" : ""}`}>
        <motion.div className={`h-full origin-left rounded-full ${tone} ${near && !over ? "guard-near" : ""}`} initial={{ width: still ? `${Math.min(100, (g.value / max) * 100)}%` : 0 }}
          animate={{ width: `${Math.min(100, (g.value / max) * 100)}%` }} transition={{ duration: 0.5, delay: still ? 0 : 1 + order * 0.06, ease: "easeOut" }} />
        <i aria-hidden className="absolute -inset-y-1 w-0.5 rounded bg-ink" style={{ left: `${(g.limit / max) * 100}%` }} />
      </div>
      <p className="mt-1 text-13 text-slate">{over ? "At the limit. " : near ? "Close to the limit. " : ""}{g.detail}</p>
    </li>
  );
}

function DayRing({ day, of }: { day: number; of: number }) {
  const left = Math.max(0, 1 - (day - 1) / of);
  const c = 2 * Math.PI * 9;
  return (
    <span className="num flex items-center gap-2 whitespace-nowrap text-15">
      <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden className="-rotate-90">
        <circle cx="12" cy="12" r="9" fill="none" stroke="var(--color-mist)" strokeWidth="4" />
        <motion.circle cx="12" cy="12" r="9" fill="none" stroke="var(--color-teal)" strokeWidth="4" strokeDasharray={c} initial={false} animate={{ strokeDashoffset: c * (1 - left) }} />
      </svg>
      Day {day} of {of}
    </span>
  );
}

function Range({ t }: { t: TradeView }) {
  if (!t.stop || !t.target || !t.last || !t.entry) return null;
  const at = (v: number) => `${Math.min(100, Math.max(0, ((v - t.stop!) / (t.target! - t.stop!)) * 100))}%`;
  return (
    <div className="num text-13 text-slate">
      <div className="relative h-5" role="img" aria-label={`Price ${usd(t.last)}, between a stop at ${usd(t.stop)} and a target at ${usd(t.target)}`}>
        <i className="absolute inset-x-0 top-2 h-1 rounded-full bg-mist" />
        <i className="absolute top-0.5 h-4 w-px bg-slate" style={{ left: at(t.entry) }} />
        <motion.i className="absolute top-1 -ml-1.5 size-3 rounded-full border-2 border-white bg-teal" initial={false} animate={{ left: at(t.last) }} transition={SPRING} />
      </div>
      <div className="flex justify-between"><span>{usd(t.stop)} stop</span><span className="text-ink">{usd(t.last)}</span><span>target {usd(t.target)}</span></div>
    </div>
  );
}

const Spark = ({ values }: { values: number[] }) => {
  const v = values.length > 1 ? values : [values[0] ?? 0, values[0] ?? 0];
  const lo = Math.min(...v) - 0.05;
  const hi = Math.max(...v) + 0.05;
  return (
    <svg viewBox="0 0 100 28" preserveAspectRatio="none" aria-hidden className="h-7 w-full max-w-[120px]">
      <polyline fill="none" stroke="var(--color-teal)" strokeWidth="2" vectorEffect="non-scaling-stroke" points={v.map((x, i) => `${(i / (v.length - 1)) * 100},${26 - ((x - lo) / (hi - lo)) * 24}`).join(" ")} />
    </svg>
  );
};

const CLASS_WORDS: Record<string, string> = { rule_change: "Rule changed", refused: "Refused", question: "Answered", acknowledged: "Acknowledged", ignored: "Ignored" };
const JOB_WORDS: Record<string, string> = {
  preflight: "Checks before the day", preopen: "Reading the morning's news", report: "Daily report", cycle: "Market check", exits: "End-of-day sales", close_day: "Closing the day", inbox: "Inbox check", final_report: "Final report", health: "Database check",
};

export function Karthik({ initial }: { initial: Dashboard }) {
  const { data: d, toasts, offline } = useLive(initial);
  const [scrub, setScrub] = useState<Point | null>(null);
  const [range, setRange] = useState("all");
  const [sheet, setSheet] = useState<{ id: number; origin: string } | null>(null);
  const [mail, setMail] = useState("in");
  const shut = useCallback(() => setSheet(null), []);

  const points = useMemo(() => {
    if (range === "all") return d.curve;
    const last = d.curve.at(-1);
    const day = last ? d.curve.filter((p) => dayName(p.t) === dayName(last.t)) : [];
    return day.length > 1 ? day : d.curve;
  }, [d.curve, range]);
  const marks = useMemo(() => d.trades.flatMap((t) => [
    ...(t.entryAt ? [{ tradeId: t.id, side: "buy" as const, symbol: t.symbol, t: t.entryAt }] : []),
    ...(t.exitAt ? [{ tradeId: t.id, side: "sell" as const, symbol: t.symbol, t: t.exitAt }] : []),
  ]), [d.trades]);

  const open = d.trades.filter((t) => t.status === "open" || t.status === "closing");
  const seen = useRef(new Set(initial.trades.map((t) => t.id)));
  const chosen = sheet && d.trades.find((t) => t.id === sheet.id);
  const next = when(d.system.nextCycle);
  const peakCost = Math.max(...d.costs.byDay.map((c) => c.usd), 0.0001);

  return (
    <LayoutGroup>
      <main className="mx-auto max-w-[1280px] pb-24 sm:px-6" inert={!!chosen}>
        <h1 className="sr-only">Investment head</h1>
        <div className="px-3 sm:px-0"><Summary d={d} scrub={scrub} offline={offline} /></div>

        <div className="mt-6 grid gap-x-8 gap-y-12 lg:grid-cols-12">
          <Section title="Performance" className="px-4 sm:px-0 lg:col-span-8">
            <div className="rounded-[12px] border border-mist bg-white p-4">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
                <ChartKey point={scrub ?? points.at(-1) ?? null} dots />
                <Segmented label="Timeframe" value={range} onChange={setRange} options={[{ value: "all", label: "Since the start" }, { value: "day", label: "Latest day" }]} />
              </div>
              {points.length > 1
                ? <Chart points={points} marks={marks} height={340} onScrub={setScrub} onOpen={(id) => setSheet({ id, origin: "trade" })} />
                : <div className="flex h-[340px] items-center"><p className="max-w-[46ch] text-17 text-slate">The line starts after two market checks. The next one is {next}.</p></div>}
            </div>
          </Section>

          <Section title="Could one bad call hurt us?" className="px-4 sm:px-0 lg:col-span-4">
            <ul className="space-y-5 pt-1">{d.guardrails.map((g, i) => <Guardrail key={g.name} g={g} order={i} />)}</ul>
          </Section>

          <Section title="Open positions" note={open.length ? `${open.length} held. Everything is sold within ${d.holdDays} trading days.` : undefined} className="lg:col-span-12 [&>h2]:px-4 [&>p]:px-4 sm:[&>*]:px-0!">
            <Sheet>
              {!open.length && <Empty>Positions appear here once an order fills. The next news check is {next}.</Empty>}
              <AnimatePresence initial={false}>
                {open.map((t) => (
                  <motion.button layout layoutId={`open-${t.id}`} exit={{ opacity: 0 }} transition={SPRING} key={t.id} type="button" onClick={() => setSheet({ id: t.id, origin: "open" })}
                    className="grid w-full gap-x-6 gap-y-3 border-t border-mist bg-white px-5 py-4 text-left first:rounded-t-[12px] first:border-t-0 last:rounded-b-[12px] md:grid-cols-[200px_120px_260px_110px_1fr] md:items-center">
                    <span><b className="block text-17 font-semibold">{t.symbol}</b><span className="block truncate text-13 text-slate">{t.company}</span></span>
                    {t.day !== null && <DayRing day={t.day} of={d.holdDays} />}
                    <Range t={t} />
                    <span className="text-17 font-medium"><Change value={t.pnlPct ?? 0} /><span className="num block text-13 font-normal text-slate">S&P 500 {pct(t.spyPct ?? 0)}</span></span>
                    <span className="line-clamp-2 text-15">{t.reason}</span>
                  </motion.button>
                ))}
              </AnimatePresence>
            </Sheet>
          </Section>

          <Section title="Trades" note={d.pace.note ? `${d.summary.completed} of ${d.summary.target} completed. ${d.pace.note}` : undefined} className="lg:col-span-12 [&>h2]:px-4 [&>p]:px-4 sm:[&>*]:px-0!">
            <Sheet>
              {!d.trades.length && <Empty>Trades appear here after the first order is placed. The next news check is {next}.</Empty>}
              <Show initial={12} rows={d.trades.map((t) => (
                <motion.button layout layoutId={`trade-${t.id}`} key={t.id} type="button" onClick={() => setSheet({ id: t.id, origin: "trade" })} transition={SPRING}
                  initial={seen.current.has(t.id) ? false : { y: -24, backgroundColor: "#CCEDE8" }} animate={{ y: 0, backgroundColor: "#FFFFFF" }}
                  className="grid w-full grid-cols-[1fr_auto] gap-x-6 gap-y-1 border-t border-mist px-5 py-3.5 text-left first:rounded-t-[12px] first:border-t-0 last:rounded-b-[12px] md:grid-cols-[90px_160px_1fr_170px_130px] md:items-center">
                  <span className="num order-3 text-13 text-slate md:order-none">{t.code}</span>
                  <span><b className="font-semibold">{t.symbol}</b> <span className="block truncate text-13 text-slate">{t.event}</span></span>
                  <span className="order-5 col-span-2 line-clamp-2 text-15 md:order-none md:col-span-1">{t.reason}</span>
                  <span className="order-4 text-right text-13 text-slate md:order-none md:text-left">{t.status === "closed" ? EXIT_WORDS[t.exitReason ?? ""] : t.status === "pending" ? "Order placed" : "Still held"}<span className="num block">{t.exitAt ?? t.entryAt ? when((t.exitAt ?? t.entryAt)!) : ""}</span></span>
                  <span className="text-right text-17 font-medium">{t.pnlPct !== null && <Change value={t.pnlPct} />}{t.spyPct !== null && <span className="num block text-13 font-normal text-slate">S&P 500 {pct(t.spyPct)}</span>}</span>
                </motion.button>
              ))} />
            </Sheet>
          </Section>

          <Section title="Decisions not taken" note="News the system scored and turned down, newest first." className="lg:col-span-7 [&>h2]:px-4 [&>p]:px-4 sm:[&>*]:px-0!">
            <Sheet>
              {!d.rejected.length && <Empty>Ideas that miss the bar appear here with the reason. The next news check is {next}.</Empty>}
              <Show initial={6} rows={d.rejected.map((r) => (
                <div key={r.id} className="border-t border-mist px-5 py-3.5 first:border-t-0">
                  <div className="flex items-baseline justify-between gap-4"><b className="font-semibold">{r.symbol} <span className="font-normal text-slate">{r.event}</span></b><span className="num whitespace-nowrap text-13 text-slate">{r.score === null ? "" : `Score ${r.score}`}</span></div>
                  <p className="text-15">{r.why}.{r.waiting ? " It may still be bought today." : ""}</p>
                  <p className="text-13 text-slate">{r.url ? <a className="link" href={r.url} target="_blank" rel="noreferrer">{r.headline}</a> : r.headline}, {r.source}</p>
                </div>
              ))} />
            </Sheet>
          </Section>

          <Section title="Sources we trust" note="Each starts with a judgement of ours. After every completed trade it moves up if we beat the S&P 500 and down if we did not." className="lg:col-span-5 [&>h2]:px-4 [&>p]:px-4 sm:[&>*]:px-0!">
            <Sheet className="overflow-x-auto">
              <table className="num w-full text-left text-15">
                <thead className="text-13 text-slate"><tr><th className="px-5 py-2.5 font-normal">Source</th><th className="px-2 font-normal">Trust</th><th className="px-2 font-normal">Over time</th><th className="whitespace-nowrap px-5 text-right font-normal">Right, wrong</th></tr></thead>
                <tbody>{d.sources.map((s) => (
                  <tr key={s.id} className="border-t border-mist"><td className="px-5 py-3">{s.name}</td><td className="px-2 font-medium">{s.trust.toFixed(2)}</td><td className="px-2"><Spark values={s.history} /></td><td className="px-5 text-right">{s.wins}, {s.losses}</td></tr>
                ))}</tbody>
                <thead className="text-13 text-slate"><tr><th className="border-t border-mist px-5 py-2.5 font-normal">Type of news</th><th className="border-t border-mist px-2 font-normal">Weight</th><th className="border-t border-mist px-2 font-normal">Over time</th><th className="border-t border-mist whitespace-nowrap px-5 text-right font-normal">Right, wrong</th></tr></thead>
                <tbody>{d.events.map((s) => (
                  <tr key={s.id} className="border-t border-mist"><td className="px-5 py-2">{s.name}</td><td className="px-2 font-medium">{s.prior.toFixed(2)}</td><td className="px-2"><Spark values={s.history} /></td><td className="px-5 text-right">{s.wins}, {s.losses}</td></tr>
                ))}</tbody>
              </table>
            </Sheet>
          </Section>

          <Section title="Rules in force" note={`Version ${d.rules.version}. Only Karthik's own emails can change them.`} className="px-4 sm:px-0 lg:col-span-5">
            <dl className="rounded-[12px] border border-mist bg-white">
              {d.rules.now.map(([k, v]) => <div key={k} className="flex justify-between gap-6 border-t border-mist px-5 py-2.5 first:border-t-0"><dt className="text-slate">{k}</dt><dd className="num text-right font-medium">{v}</dd></div>)}
            </dl>
            <h3 className="mt-6 text-17 font-semibold">Changes</h3>
            <ol className="mt-2 space-y-4">
              {d.rules.changes.map((r) => (
                <li key={r.id}>
                  <p className="text-15">{r.reason}</p>
                  {r.quote && <blockquote className="mt-1 border-l-2 border-teal pl-3 text-15 text-slate">{r.quote}</blockquote>}
                  <p className="num text-13 text-slate">In force from {when(r.from)}</p>
                </li>
              ))}
            </ol>
          </Section>

          <Section title="Email" className="px-4 sm:px-0 lg:col-span-7" note="Messages from anyone but Karthik are never opened or answered, so only their arrival is shown.">
            <Segmented label="Which emails" value={mail} onChange={setMail} options={[{ value: "in", label: "Received" }, { value: "out", label: "Sent" }]} />
            <div className="mt-3 rounded-[12px] border border-mist bg-white">
              {mail === "in"
                ? d.emailsIn.length ? <Show initial={8} rows={d.emailsIn.map((e) => (
                  <details key={e.id} className="border-t border-mist px-5 py-3 first:border-t-0">
                    <summary className="flex flex-wrap justify-between gap-x-4"><span><b className="font-semibold">{CLASS_WORDS[e.classification]}</b> {e.subject ?? e.from}</span><span className="num text-13 text-slate">{when(e.at)}</span></summary>
                    <p className="mt-2 text-15">{e.action}</p>
                    {e.body && <p className="mt-2 whitespace-pre-wrap border-l-2 border-mist pl-3 text-15 text-slate">{e.body}</p>}
                  </details>
                ))} /> : <Empty>Emails appear here within ten minutes of arriving, once trading has started.</Empty>
                : d.emailsOut.length ? <Show initial={8} rows={d.emailsOut.map((e) => (
                  <details key={e.id} className="border-t border-mist px-5 py-3 first:border-t-0">
                    <summary className="flex flex-wrap justify-between gap-x-4"><span>{e.status === "failed" && <b className="font-semibold text-loss">Not sent </b>}{e.subject}</span><span className="num text-13 text-slate">{when(e.at)}</span></summary>
                    <p className="mt-2 whitespace-pre-wrap break-words text-15">{e.body}</p>
                  </details>
                ))} /> : <Empty>The first email goes out when trading starts. Daily reports follow at {d.reportTime} India time.</Empty>}
            </div>
          </Section>

          <Section title="What it costs to run" note="AI use at list price. Hosting, data and the AI itself are on free plans, so the bill is $0." className="px-4 sm:px-0 lg:col-span-5">
            <div className="rounded-[12px] border border-mist bg-white p-5">
              {d.costs.byDay.length ? (
                <>
                  <ul className="flex h-32 items-end gap-3" aria-label="Cost per day">
                    {d.costs.byDay.slice(-7).map((c) => (
                      <li key={c.day} className="num flex h-full flex-1 flex-col justify-end text-center text-13 text-slate" title={plural(c.calls, "AI call")}>
                        <span className="text-ink">{usd(c.usd, 3)}</span>
                        <i aria-hidden className="mx-auto mt-1 w-full max-w-[48px] rounded-t-[4px] bg-teal" style={{ height: `${Math.max(2, (c.usd / peakCost) * 70)}%` }} />
                        <span className="mt-1">{dayName(`${c.day}T17:00:00Z`)}</span>
                      </li>
                    ))}
                  </ul>
                  <table className="num mt-5 w-full text-left text-15">
                    <thead className="text-13 text-slate"><tr><th className="pb-1 font-normal">AI used for</th><th className="pb-1 text-right font-normal">Calls</th><th className="pb-1 text-right font-normal">Failed</th><th className="pb-1 text-right font-normal">Cost</th></tr></thead>
                    <tbody>{d.costs.byPurpose.map((p) => <tr key={p.purpose} className="border-t border-mist"><td className="py-1.5 first-letter:uppercase">{p.purpose}</td><td className="text-right">{p.calls}</td><td className="text-right">{p.failed}</td><td className="text-right">{usd(p.usd, 3)}</td></tr>)}</tbody>
                  </table>
                </>
              ) : <p className="text-15 text-slate">Costs appear here after the first AI call. The next news check is {next}.</p>}
            </div>
          </Section>

          <Section title="Scheduled jobs" note="The latest run of each, then the full log." className="lg:col-span-7 [&>h2]:px-4 [&>p]:px-4 sm:[&>*]:px-0!">
            <Sheet>
              {!d.lastRuns.length && <Empty>Runs appear here once the schedule starts.</Empty>}
              {d.lastRuns.map((r) => <Run key={r.id} r={r} />)}
              {d.runs.length > 0 && (
                <details className="border-t border-mist">
                  <summary className="link px-5 py-3 text-15">Last {d.runs.length} runs</summary>
                  {d.runs.map((r) => <Run key={r.id} r={r} />)}
                </details>
              )}
            </Sheet>
          </Section>
        </div>
        <p className="mt-12 px-4 text-13 text-slate sm:px-0">All times are India time. This is a practice account with no real money.</p>
      </main>
      <AnimatePresence>{chosen && <TradeSheet key="sheet" trade={chosen} origin={sheet.origin} onClose={shut} />}</AnimatePresence>
      <Toasts items={toasts} />
    </LayoutGroup>
  );
}

function Run({ r }: { r: Dashboard["runs"][number] }) {
  const word = r.status === "ok" ? (r.errors.length ? "Finished with a problem" : "Finished") : r.status === "skipped" ? "Skipped" : r.status === "running" ? "Running" : "Failed";
  const tone = r.status === "failed" ? "bg-loss" : r.errors.length && r.status === "ok" ? "bg-amber" : r.status === "ok" ? "bg-gain" : "bg-benchmark";
  return (
    <div className="border-t border-mist px-5 py-2.5 first:border-t-0">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4">
        <span className="flex items-center gap-2"><i aria-hidden className={`size-2 rounded-full ${tone}`} />{JOB_WORDS[r.job] ?? r.job}<span className="text-slate">{word}</span></span>
        <span className="num text-13 text-slate">{when(r.started_at)}</span>
      </div>
      {r.errors.map((e, i) => <p key={i} className="mt-0.5 break-words pl-4 text-13 text-slate">{e}</p>)}
    </div>
  );
}
