"use client";

import { useEffect, useState } from "react";

const DIGITS = "0123456789";

/** A figure whose changed digits roll to their new value. Unchanged digits stay still. */
export function Roll({ value, className = "" }: { value: string; className?: string }) {
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  const chars = [...value];
  return (
    <span className={className}>
      <span className="sr-only">{value}</span>
      <span aria-hidden className="roll">
        {chars.map((c, i) => {
          const fromEnd = chars.length - i;
          const d = DIGITS.indexOf(c);
          return d < 0 ? <span key={`s${fromEnd}`}>{c}</span> : (
            <span key={fromEnd} className="roll-slot">
              <span className="roll-column" style={{ transform: `translateY(${ready ? -d * 10 : 0}%)`, transitionDelay: `${i * 25}ms` }}>
                {[...DIGITS].map((x) => <span key={x}>{x}</span>)}
              </span>
            </span>
          );
        })}
      </span>
    </span>
  );
}
