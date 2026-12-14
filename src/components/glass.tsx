"use client";

import { animate, useReducedMotion } from "motion/react";
import { useEffect, useId, useRef, useState, type CSSProperties, type ReactNode } from "react";

/** Pixels of bend at the rim, blur behind, and how far the curved edge reaches in. */
const THICKNESS = {
  thin: { bend: 18, blur: 5, edge: 14 },
  thick: { bend: 46, blur: 9, edge: 30 },
} as const;

const maps = new Map<string, string>();

/** Red and green carry the sideways and downward push. Grey means none, so the centre stays clear and only the rim bends. */
function displacementMap(w: number, h: number, radius: number, edge: number): string {
  const key = `${w}x${h}r${radius}e${edge}`;
  const hit = maps.get(key);
  if (hit) return hit;
  // Half resolution is enough: the filter smooths it, and large panels stay cheap.
  const cw = Math.ceil(w / 2);
  const ch = Math.ceil(h / 2);
  const canvas = document.createElement("canvas");
  canvas.width = cw;
  canvas.height = ch;
  const g = canvas.getContext("2d")!;
  const img = g.createImageData(cw, ch);
  const r = Math.min(radius, w / 2, h / 2);
  for (let y = 0; y < ch; y++) {
    for (let x = 0; x < cw; x++) {
      const px = x * 2 + 1 - w / 2;
      const py = y * 2 + 1 - h / 2;
      const qx = Math.abs(px) - (w / 2 - r);
      const qy = Math.abs(py) - (h / 2 - r);
      const outX = Math.max(qx, 0);
      const outY = Math.max(qy, 0);
      const depth = r - (Math.hypot(outX, outY) + Math.min(Math.max(qx, qy), 0));
      let nx = 0;
      let ny = 0;
      if (outX || outY) {
        const len = Math.hypot(outX, outY);
        nx = (outX / len) * Math.sign(px);
        ny = (outY / len) * Math.sign(py);
      } else if (qx > qy) nx = Math.sign(px);
      else ny = Math.sign(py);
      const push = Math.max(0, 1 - Math.max(0, depth) / edge) ** 2;
      const i = (y * cw + x) * 4;
      img.data[i] = 128 - nx * push * 127;
      img.data[i + 1] = 128 - ny * push * 127;
      img.data[i + 2] = 128;
      img.data[i + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  const url = canvas.toDataURL();
  if (maps.size > 40) maps.delete(maps.keys().next().value!);
  maps.set(key, url);
  return url;
}

/** Only Chromium can run an SVG filter on what is behind an element. Others claim support but draw nothing. */
const canRefract = () =>
  typeof navigator !== "undefined" &&
  !!(navigator as { userAgentData?: { brands: { brand: string }[] } }).userAgentData?.brands.some((b) => b.brand === "Chromium");

interface Props {
  children: ReactNode;
  className?: string;
  style?: CSSProperties;
  thickness?: keyof typeof THICKNESS;
  radius?: number;
  /** Opacity of the white tint. Raised where dark content passes behind small text. */
  tint?: number;
}

export function Glass({ children, className = "", style, thickness = "thin", radius = 20, tint = 0.34 }: Props) {
  const id = `glass-${useId().replace(/[^a-z0-9]/gi, "")}`;
  const back = useRef<HTMLDivElement>(null);
  const bendRef = useRef<SVGFEDisplacementMapElement>(null);
  const [map, setMap] = useState<{ url: string; w: number; h: number } | null>(null);
  const still = useReducedMotion();
  const { bend, blur, edge } = THICKNESS[thickness];

  useEffect(() => {
    if (!canRefract() || !back.current) return;
    let timer: ReturnType<typeof setTimeout>;
    const measure = () => {
      const { offsetWidth: w, offsetHeight: h } = back.current!;
      if (w && h) setMap({ url: displacementMap(w, h, radius, edge), w, h });
    };
    const observer = new ResizeObserver(() => {
      clearTimeout(timer);
      timer = setTimeout(measure, 80);
    });
    measure();
    observer.observe(back.current);
    return () => {
      clearTimeout(timer);
      observer.disconnect();
    };
  }, [radius, edge]);

  // The glass arrives by gaining blur and bend from nothing, not by fading in.
  const refracting = map !== null;
  useEffect(() => {
    const paint = (p: number) => {
      const el = back.current;
      if (!el) return;
      bendRef.current?.setAttribute("scale", String(bend * p));
      const filter = refracting ? `url(#${id}) blur(${blur * 0.5 * p}px) saturate(${1 + 0.6 * p})` : `blur(${16 * p}px) saturate(${1 + 0.8 * p})`;
      el.style.setProperty("backdrop-filter", filter);
      el.style.setProperty("-webkit-backdrop-filter", filter);
    };
    if (still) {
      paint(1);
      return;
    }
    const run = animate(0, 1, { duration: 0.45, ease: "easeOut", onUpdate: paint });
    return () => run.stop();
  }, [refracting, still, id, bend, blur]);

  return (
    <div className={`glass ${className}`} style={{ borderRadius: radius, ...style }}>
      {map && (
        <svg aria-hidden width="0" height="0" className="absolute">
          <filter id={id} x="0" y="0" width={map.w} height={map.h} filterUnits="userSpaceOnUse" primitiveUnits="userSpaceOnUse" colorInterpolationFilters="sRGB">
            <feImage href={map.url} x="0" y="0" width={map.w} height={map.h} preserveAspectRatio="none" result="map" />
            <feDisplacementMap ref={bendRef} in="SourceGraphic" in2="map" scale={bend} xChannelSelector="R" yChannelSelector="G" />
          </filter>
        </svg>
      )}
      <div ref={back} className="glass-back" data-thick={thickness === "thick"} style={{ "--tint": tint } as CSSProperties} />
      {children}
    </div>
  );
}
