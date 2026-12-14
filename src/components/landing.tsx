"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import type { Dashboard } from "@/lib/dashboard";
import { pct, usd } from "@/lib/format";
import { Chart } from "./chart";
import { Glass } from "./glass";
import { useLive } from "./live";

export function Landing({ initial }: { initial: Dashboard }) {
  const { data: d } = useLive(initial);
  const [height, setHeight] = useState(0);
  useEffect(() => {
    const measure = () => setHeight(window.innerHeight);
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, []);
  const s = d.summary;
  const views = [
    { href: "/karthik", name: "Investment head", line: `${usd(s.equity, 0)}, ${pct(s.returnPct)} since the start. The S&P 500 is ${pct(s.spyPct)}.` },
    { href: "/family", name: "Family", line: "One family's share, what it holds, and how it is protected." },
    { href: "/anand", name: "Owner", line: `${s.completed} of ${s.target} trades completed, and how your approach would have done.` },
  ];
  return (
    <main className="relative flex min-h-dvh flex-col justify-between overflow-hidden px-5 py-6 sm:px-10 sm:py-10">
      <div aria-hidden className="absolute inset-0">{height > 0 && d.curve.length > 1 && <Chart bare points={d.curve} height={height} />}</div>
      <div className="relative">
        <h1 className="text-28 font-semibold">Anchorline news pilot</h1>
        <p className="mt-1 max-w-[64ch] text-17 text-slate">{d.curve.length > 1 ? "Behind this page: the practice portfolio in teal, the S&P 500 in grey." : "The portfolio line is drawn here once trading starts."}</p>
      </div>
      <div className="relative mt-16 grid gap-4 md:grid-cols-3 md:gap-6">
        {views.map((v) => (
          <Link key={v.href} href={v.href} className="rounded-[28px]!">
            <Glass thickness="thick" radius={28} className="flex h-full min-h-[190px] flex-col justify-end p-6">
              <h2 className="text-28 font-semibold">{v.name}</h2>
              <p className="num mt-1 text-17">{v.line}</p>
            </Glass>
          </Link>
        ))}
      </div>
    </main>
  );
}
