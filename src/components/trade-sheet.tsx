"use client";

import { motion, useReducedMotion } from "motion/react";
import { useEffect, useRef } from "react";
import type { TradeView } from "@/lib/dashboard";
import { pct, signedUsd, usd } from "@/lib/format";
import { Glass } from "./glass";
import { Change, EXIT_WORDS, when } from "./words";

const SPRING = { type: "spring", stiffness: 420, damping: 38 } as const;

function Fact({ name, children }: { name: string; children: React.ReactNode }) {
  return <div><dt className="text-13 text-slate">{name}</dt><dd className="num text-15">{children}</dd></div>;
}

/** Everything needed to check one trade. Grows out of the row that was clicked. */
export function TradeSheet({ trade: t, origin, onClose }: { trade: TradeView; origin: string; onClose: () => void }) {
  const close = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const still = useReducedMotion();

  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    close.current?.focus({ preventScroll: true });
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      if (e.key !== "Tab") return;
      const all = [...panel.current!.querySelectorAll<HTMLElement>("a[href], button")];
      const edge = e.shiftKey ? all[0] : all.at(-1);
      if (document.activeElement === edge) {
        e.preventDefault();
        (e.shiftKey ? all.at(-1) : all[0])?.focus();
      }
    };
    document.addEventListener("keydown", key);
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", key);
      document.body.style.overflow = "";
      before?.focus({ preventScroll: true });
    };
  }, [onClose]);

  const rise = (delay: number) => (still ? {} : { initial: { y: 22, opacity: 0 }, animate: { y: 0, opacity: 1 }, transition: { ...SPRING, delay } });

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto p-3 sm:p-8">
      <motion.button type="button" aria-label="Close" tabIndex={-1} onClick={onClose} className="fixed inset-0 bg-porcelain/60" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} />
      <motion.div ref={panel} layoutId={still ? undefined : `${origin}-${t.id}`} transition={SPRING} role="dialog" aria-modal="true" aria-labelledby="sheet-title" className="relative w-full max-w-[720px]" style={{ borderRadius: 28 }}>
        <Glass thickness="thick" radius={28} tint={0.78} className="p-5 sm:p-7">
          <div className="flex items-start justify-between gap-4">
            <div>
              <h2 id="sheet-title" className="text-28 font-semibold">{t.company}</h2>
              <p className="num text-15 text-slate">{t.symbol}, trade {t.code}, {t.status === "closed" ? "completed" : t.status === "pending" ? "order placed, not filled yet" : `open, ${t.day === null ? "" : `day ${t.day}`}`}</p>
            </div>
            <button ref={close} type="button" onClick={onClose} className="rounded-[10px] bg-white px-3.5 py-1.5 text-15 font-medium">Close</button>
          </div>

          {t.pnlPct !== null && (
            <p className="mt-4 text-21">
              <Change value={t.pnlPct} digits={2} className="font-semibold" /> <span className="num text-slate">({signedUsd(t.pnl ?? 0)})</span>
              {t.spyPct !== null && <span className="num text-17 text-slate"> while the S&P 500 moved {pct(t.spyPct, 2)}</span>}
            </p>
          )}

          <motion.section {...rise(0.08)} className="mt-5 rounded-[16px] bg-white p-4 sm:p-5">
            <h3 className="text-17 font-semibold">Why we bought</h3>
            <p className="mt-1.5 text-17">{t.reason}</p>
            {t.risks && <p className="mt-2 text-15 text-slate">What could go wrong: {t.risks}</p>}
          </motion.section>

          <motion.section {...rise(0.14)} className="mt-3 rounded-[16px] bg-white p-4 sm:p-5">
            <h3 className="text-17 font-semibold">The news</h3>
            <p className="mt-1.5"><a className="link text-17" href={t.url} target="_blank" rel="noreferrer">{t.headline}</a></p>
            <p className="mt-1 text-13 text-slate">{t.source}{t.newsAt && `, published ${when(t.newsAt)}`}</p>
            {t.quote && <blockquote className="mt-3 border-l-2 border-teal pl-3 text-15">{t.quote}</blockquote>}
            {t.links.length > 1 && (
              <ul className="mt-3 space-y-1 text-13 text-slate">
                {t.links.filter((l) => l.url !== t.url).map((l) => <li key={l.url}>Also reported by {l.source}: <a className="link" href={l.url} target="_blank" rel="noreferrer">{l.headline}</a></li>)}
              </ul>
            )}
          </motion.section>

          <motion.section {...rise(0.2)} className="mt-3 rounded-[16px] bg-white p-4 sm:p-5">
            <h3 className="text-17 font-semibold">The trade</h3>
            <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-3">
              <Fact name="Type of news">{t.event}</Fact>
              <Fact name="Confidence">{t.confidence} of 100</Fact>
              <Fact name="Score">{t.score} of 100</Fact>
              <Fact name="Bought">{t.entry ? `${t.qty} at ${usd(t.entry)}` : `${t.qty} ordered`}</Fact>
              <Fact name="When">{t.entryAt ? when(t.entryAt) : "Waiting to fill"}</Fact>
              <Fact name="Cost">{t.entry ? usd(t.qty * t.entry, 0) : "Waiting to fill"}</Fact>
              {t.exit && t.exitAt ? (
                <>
                  <Fact name="Sold">{usd(t.exit)}</Fact>
                  <Fact name="When">{when(t.exitAt)}</Fact>
                  <Fact name="Why we sold">{EXIT_WORDS[t.exitReason ?? ""] ?? t.exitReason}</Fact>
                </>
              ) : t.stop && t.target && (
                <>
                  <Fact name="Price now">{t.last ? usd(t.last) : "Not recorded"}</Fact>
                  <Fact name={t.trailing ? "Stop, raised" : "Stop"}>{usd(t.stop)}</Fact>
                  <Fact name="Target">{usd(t.target)}</Fact>
                </>
              )}
            </dl>
            {t.exitNote && t.status === "closed" && <p className="mt-3 text-13 text-slate">{t.exitNote}</p>}
          </motion.section>

          <motion.section {...rise(0.26)} className="mt-3 rounded-[16px] bg-white p-4 sm:p-5">
            <h3 className="text-17 font-semibold">Orders at Alpaca</h3>
            {t.orders.length ? (
              <div className="mt-2 overflow-x-auto">
                <table className="num w-full text-left text-13">
                  <thead className="text-slate"><tr>{["Order ID", "Order", "Status", "Price", "Time"].map((h) => <th key={h} className="py-1 pr-4 font-normal">{h}</th>)}</tr></thead>
                  <tbody>
                    {t.orders.map((o, i) => (
                      <tr key={i} className="border-t border-mist">
                        <td className="max-w-[170px] truncate py-1.5 pr-4" title={o.id ?? ""}>{o.id?.startsWith("ANC") ? o.id : "Set by Alpaca"}</td>
                        <td className="whitespace-nowrap py-1.5 pr-4">{o.side === "buy" ? "Buy" : "Sell"} {o.filled || o.qty}, {o.type}</td>
                        <td className="py-1.5 pr-4">{o.status}</td>
                        <td className="py-1.5 pr-4">{o.price ? usd(o.price) : "Market"}</td>
                        <td className="whitespace-nowrap py-1.5">{when(o.at)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : <p className="mt-1.5 text-15 text-slate">Orders appear here after the next check, which runs every five minutes.</p>}
          </motion.section>

          {t.status === "closed" && (
            <motion.section {...rise(0.32)} className="mt-3 rounded-[16px] bg-white p-4 sm:p-5">
              <h3 className="text-17 font-semibold">What the system learned</h3>
              {t.lessons.length
                ? <ul className="num mt-1.5 space-y-1 text-15">{t.lessons.map((l) => <li key={l.name}>{l.name}: weight {l.after >= l.before ? "up" : "down"} from {l.before.toFixed(2)} to {l.after.toFixed(2)}</li>)}</ul>
                : <p className="mt-1.5 text-15 text-slate">Worked out after the US market closes, at 2:45 am India time.</p>}
            </motion.section>
          )}
        </Glass>
      </motion.div>
    </div>
  );
}
