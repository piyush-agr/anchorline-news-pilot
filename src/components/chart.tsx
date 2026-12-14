"use client";

import { scaleLinear } from "@visx/scale";
import { line } from "@visx/shape";
import { curveMonotoneX } from "@visx/curve";
import { animate, useReducedMotion } from "motion/react";
import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { pct } from "@/lib/format";
import { dayName, when } from "./words";

export interface Point { t: string; port: number; spy: number; value: number }
export interface Mark { tradeId: number; side: "buy" | "sell"; symbol: string; t: string }

const COLUMNS = 140;
const PAD = { top: 16, right: 12, bottom: 28, left: 48 };
const path = line<[number, number]>({ x: (d) => d[0], y: (d) => d[1], curve: curveMonotoneX });

const sample = (a: number[], i: number) => {
  const lo = Math.floor(i);
  const hi = Math.min(a.length - 1, lo + 1);
  return a[lo]! + (a[hi]! - a[lo]!) * (i - lo);
};
const resample = (a: number[]) => Array.from({ length: COLUMNS }, (_, i) => sample(a, (i / (COLUMNS - 1)) * (a.length - 1)));

interface Props {
  points: Point[];
  marks?: Mark[];
  height: number;
  /** Names for the two lines, used in the description read by screen readers. */
  names?: [string, string];
  onScrub?: (p: Point | null) => void;
  onOpen?: (tradeId: number) => void;
  /** Lines only, for use behind other content. */
  bare?: boolean;
}

/** The x axis counts readings, not hours, so nights and weekends take no space. */
export function Chart({ points, marks = [], height, names = ["Portfolio", "S&P 500"], onScrub, onOpen, bare = false }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const portRef = useRef<SVGPathElement>(null);
  const spyRef = useRef<SVGPathElement>(null);
  const clipRef = useRef<SVGRectElement>(null);
  const shown = useRef<{ port: number[]; spy: number[] } | null>(null);
  const [width, setWidth] = useState(0);
  const [drawn, setDrawn] = useState(false);
  const [hover, setHover] = useState<number | null>(null);
  const still = useReducedMotion();
  const clip = `clip-${useId().replace(/[^a-z0-9]/gi, "")}`;
  const pad = bare ? { top: 8, right: 0, bottom: 8, left: 0 } : PAD;

  useEffect(() => {
    const el = box.current!;
    const observer = new ResizeObserver(() => setWidth(el.clientWidth));
    observer.observe(el);
    setWidth(el.clientWidth);
    return () => observer.disconnect();
  }, []);

  const { x, y, ticks } = useMemo(() => {
    const values = points.flatMap((p) => [p.port, p.spy]).concat(0);
    const lo = Math.min(...values);
    const hi = Math.max(...values);
    const room = Math.max(0.25, (hi - lo) * 0.12);
    const yScale = scaleLinear<number>({ domain: [lo - room, hi + room], range: [height - pad.bottom, pad.top] });
    return {
      x: scaleLinear<number>({ domain: [0, Math.max(1, points.length - 1)], range: [pad.left, Math.max(pad.left + 1, width - pad.right)] }),
      y: yScale,
      ticks: yScale.ticks(4),
    };
  }, [points, width, height, pad.bottom, pad.top, pad.left, pad.right]);

  // Morphs from whatever is on screen to the new data, so a change of timeframe reads as one line moving.
  useEffect(() => {
    if (!width || points.length < 2) return;
    const to = { port: resample(points.map((p) => y(p.port))), spy: resample(points.map((p) => y(p.spy))) };
    const from = shown.current ?? to;
    const xs = (i: number) => pad.left + (i / (COLUMNS - 1)) * (width - pad.left - pad.right);
    const paint = (k: number) => {
      const mix = (a: number[], b: number[]) => a.map((v, i) => v + (b[i]! - v) * k);
      const now = { port: mix(from.port, to.port), spy: mix(from.spy, to.spy) };
      portRef.current?.setAttribute("d", path(now.port.map((v, i) => [xs(i), v])) ?? "");
      spyRef.current?.setAttribute("d", path(now.spy.map((v, i) => [xs(i), v])) ?? "");
      shown.current = now;
    };
    if (still || !shown.current) {
      paint(1);
      return;
    }
    const run = animate(0, 1, { duration: 0.6, ease: [0.3, 0, 0.1, 1], onUpdate: paint });
    return () => run.stop();
  }, [points, width, y, still, pad.left, pad.right]);

  const ready = width > 0 && points.length > 1;
  useEffect(() => {
    if (!ready || drawn) return;
    if (still) {
      setDrawn(true);
      return;
    }
    const run = animate(0, width, {
      duration: 0.9, ease: [0.4, 0, 0.2, 1],
      onUpdate: (w) => clipRef.current?.setAttribute("width", String(w)),
      onComplete: () => setDrawn(true),
    });
    return () => run.stop();
  }, [ready, drawn, still, width]);

  const dots = useMemo(() => {
    const used = new Map<number, number>();
    return marks.flatMap((m) => {
      const t = new Date(m.t).getTime();
      const first = points[0];
      if (!first || t < new Date(first.t).getTime() - 600_000) return [];
      let i = points.findIndex((p) => new Date(p.t).getTime() >= t);
      if (i < 0) i = points.length - 1;
      const column = Math.round(x(i) / 10);
      const stacked = used.get(column) ?? 0;
      used.set(column, stacked + 1);
      return [{ ...m, i, cx: x(i), cy: y(points[i]!.port) - stacked * 13 }];
    }).sort((a, b) => a.i - b.i);
  }, [marks, points, x, y]);

  const scrub = useCallback((clientX: number) => {
    const left = box.current!.getBoundingClientRect().left;
    const i = Math.round(Math.min(points.length - 1, Math.max(0, x.invert(clientX - left))));
    setHover(i);
    onScrub?.(points[i] ?? null);
  }, [points, x, onScrub]);
  const leave = () => {
    setHover(null);
    onScrub?.(null);
  };

  const days = points.flatMap((p, i) => (i === 0 || dayName(p.t) !== dayName(points[i - 1]!.t) ? [{ i, label: dayName(p.t) }] : []));
  const oneDay = days.length < 2;
  const xTicks = oneDay
    ? [0, 0.33, 0.66].map((f) => Math.round(f * (points.length - 1))).map((i) => ({ i, label: points[i] ? when(points[i].t, "time") : "" }))
    : days;
  let edge = -Infinity;
  const labels = xTicks.flatMap((d) => {
    const end = width - x(d.i) < 80;
    const from = end ? Math.min(x(d.i), width - pad.right) - 72 : x(d.i);
    if (from < edge + 8) return [];
    edge = from + 72;
    return [{ ...d, end }];
  });
  const at = hover === null ? null : points[hover];
  const last = points.at(-1);

  return (
    <div ref={box} style={{ height }} className="relative w-full select-none">
      {ready && (
        <svg
          width={width} height={height} role={bare ? undefined : "group"} aria-hidden={bare}
          aria-label={bare || !last ? undefined : `${names[0]} ${pct(last.port)}, ${names[1]} ${pct(last.spy)}`}
          onPointerMove={bare ? undefined : (e) => scrub(e.clientX)} onPointerLeave={bare ? undefined : leave}
          style={{ touchAction: "pan-y", display: "block" }}
        >
          <clipPath id={clip}><rect ref={clipRef} x="0" y="0" width="0" height={height} /></clipPath>
          {!bare && ticks.map((t) => (
            <g key={t}>
              <line x1={pad.left} x2={width - pad.right} y1={y(t)} y2={y(t)} stroke="var(--color-mist)" strokeWidth={t === 0 ? 1.5 : 1} />
              <text x={pad.left - 8} y={y(t)} dy="0.32em" textAnchor="end" className="num fill-slate text-13">{pct(t, ticks[1]! - ticks[0]! < 0.5 ? 2 : 1)}</text>
            </g>
          ))}
          {!bare && labels.map((d) => (
            <text key={d.i} x={x(d.i)} y={height - 8} textAnchor={d.end ? "end" : "start"} className="num fill-slate text-13">{d.label}</text>
          ))}
          <g clipPath={drawn ? undefined : `url(#${clip})`} fill="none" strokeLinecap="round" strokeLinejoin="round">
            <path ref={spyRef} stroke="var(--color-benchmark)" strokeWidth={bare ? 2.5 : 2} />
            <path ref={portRef} stroke="var(--color-teal)" strokeWidth={bare ? 4 : 2.5} />
          </g>
          {at && (
            <g pointerEvents="none">
              <line x1={x(hover!)} x2={x(hover!)} y1={pad.top} y2={height - pad.bottom} stroke="var(--color-slate)" strokeWidth="1" />
              <circle cx={x(hover!)} cy={y(at.spy)} r="4" fill="var(--color-benchmark)" stroke="#fff" strokeWidth="2" />
              <circle cx={x(hover!)} cy={y(at.port)} r="4.5" fill="var(--color-teal)" stroke="#fff" strokeWidth="2" />
            </g>
          )}
          {!bare && dots.map((d, n) => {
            const near = hover !== null && Math.abs(x(hover) - d.cx) < 14;
            return (
              <g
                key={`${d.tradeId}-${d.side}`} role="button" tabIndex={0} aria-label={`${d.side === "buy" ? "Bought" : "Sold"} ${d.symbol}, ${when(d.t)}. Open this trade.`}
                onClick={() => onOpen?.(d.tradeId)} onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), onOpen?.(d.tradeId))}
                className="cursor-pointer"
                style={{
                  transform: `translate(${d.cx}px, ${d.cy}px) scale(${drawn ? (near ? 1.5 : 1) : 0})`,
                  transition: still ? undefined : `transform ${drawn && hover === null ? 320 : 140}ms cubic-bezier(.2,1.3,.4,1) ${hover === null && !near ? Math.min(n * 30, 450) : 0}ms`,
                }}
              >
                <circle r="13" fill="transparent" />
                <circle r="5" fill={d.side === "buy" ? "var(--color-teal)" : "#fff"} stroke={d.side === "buy" ? "#fff" : "var(--color-teal)"} strokeWidth="2" />
              </g>
            );
          })}
        </svg>
      )}
    </div>
  );
}

export function ChartKey({ point, names = ["Portfolio", "S&P 500"], dots = false }: { point: Point | null; names?: [string, string]; dots?: boolean }) {
  return (
    <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-13 text-slate">
      <span className="flex items-center gap-2"><i aria-hidden className="h-[3px] w-5 rounded bg-teal" />{names[0]} {point && <b className="num font-medium text-ink">{pct(point.port, 2)}</b>}</span>
      <span className="flex items-center gap-2"><i aria-hidden className="h-[3px] w-5 rounded bg-benchmark" />{names[1]} {point && <b className="num font-medium text-ink">{pct(point.spy, 2)}</b>}</span>
      {dots && <span className="flex items-center gap-2"><i aria-hidden className="size-2.5 rounded-full bg-teal" />Bought</span>}
      {dots && <span className="flex items-center gap-2"><i aria-hidden className="size-2.5 rounded-full border-2 border-teal bg-white" />Sold</span>}
    </div>
  );
}
