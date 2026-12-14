"use client";

import { animate, useMotionValue, useReducedMotion, motion } from "motion/react";
import Link from "next/link";
import { useLayoutEffect, useRef } from "react";
import { Glass } from "./glass";

interface Option { value: string; label: string; href?: string }

/** The marker stretches towards the new option: its leading edge moves first, then the trailing edge catches up. */
export function Segmented({ options, value, onChange, label }: { options: Option[]; value: string; onChange?: (v: string) => void; label: string }) {
  const wrap = useRef<HTMLDivElement>(null);
  const left = useMotionValue(0);
  const right = useMotionValue(0);
  const placed = useRef(false);
  const still = useReducedMotion();

  useLayoutEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const place = (jump: boolean) => {
      const on = el.querySelector<HTMLElement>("[data-on=true]");
      if (!on) return;
      const l = on.offsetLeft;
      const r = el.offsetWidth - on.offsetLeft - on.offsetWidth;
      if (jump) {
        left.set(l);
        right.set(r);
        return;
      }
      const lead = { type: "spring", stiffness: 520, damping: 38 } as const;
      const trail = { type: "spring", stiffness: 210, damping: 27 } as const;
      const goingRight = l > left.get();
      animate(left, l, goingRight ? trail : lead);
      animate(right, r, goingRight ? lead : trail);
    };
    place(!placed.current || !!still);
    placed.current = true;
    const observer = new ResizeObserver(() => place(true));
    observer.observe(el);
    return () => observer.disconnect();
  }, [value, left, right, still]);

  return (
    <Glass radius={14} tint={0.5} className="inline-block max-w-full">
      <div ref={wrap} role="group" aria-label={label} className="relative flex p-1">
        <motion.span aria-hidden className="absolute inset-y-1 rounded-[10px] bg-wash" style={{ left, right }} />
        {options.map((o) => {
          const on = o.value === value;
          const cls = `relative whitespace-nowrap rounded-[10px] px-3.5 py-1.5 text-15 ${on ? "font-medium text-ink" : "text-slate hover:text-ink"}`;
          return o.href
            ? <Link key={o.value} href={o.href} data-on={on} aria-current={on ? "page" : undefined} className={cls}>{o.label}</Link>
            : <button key={o.value} type="button" data-on={on} aria-pressed={on} onClick={() => onChange?.(o.value)} className={cls}>{o.label}</button>;
        })}
      </div>
    </Glass>
  );
}
