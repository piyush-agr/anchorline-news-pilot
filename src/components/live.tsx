"use client";

import { AnimatePresence, motion } from "motion/react";
import { useEffect, useRef, useState } from "react";
import type { Dashboard } from "@/lib/dashboard";
import { Glass } from "./glass";

interface Toast { id: number; message: string }
const ANNOUNCED = new Set(["bought", "sold", "trimmed", "rules", "pause", "kill"]);

/** Refetches when the system records something new, and once a minute in case that signal is missed. */
export function useLive(initial: Dashboard) {
  const [data, setData] = useState(initial);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [offline, setOffline] = useState(false);
  const busy = useRef(false);

  useEffect(() => {
    let stop = false;
    const load = async () => {
      if (busy.current || document.hidden) return;
      busy.current = true;
      try {
        const res = await fetch("/api/data", { cache: "no-store" });
        if (!res.ok) throw new Error();
        const next = (await res.json()) as Dashboard;
        if (!stop) {
          setData(next);
          setOffline(false);
        }
      } catch {
        if (!stop) setOffline(true);
      } finally {
        busy.current = false;
      }
    };
    const timer = setInterval(load, 60_000);
    document.addEventListener("visibilitychange", load);

    let close: (() => void) | undefined;
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
    if (url && key) {
      import("@supabase/supabase-js").then(({ createClient }) => {
        if (stop) return;
        const client = createClient(url, key, { auth: { persistSession: false } });
        const channel = client.channel("activity").on("postgres_changes", { event: "INSERT", schema: "public", table: "activity" }, ({ new: row }) => {
          // The shared copy on the server lives for 8 seconds, so wait until it has expired.
          setTimeout(load, 8500);
          if (!ANNOUNCED.has(row.kind)) return;
          setToasts((t) => [...t.slice(-2), { id: row.id, message: row.message }]);
          setTimeout(() => setToasts((t) => t.filter((x) => x.id !== row.id)), 7000);
        }).subscribe();
        close = () => void client.removeChannel(channel);
      });
    }
    return () => {
      stop = true;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", load);
      close?.();
    };
  }, []);

  return { data, toasts, offline };
}

export function Toasts({ items }: { items: Toast[] }) {
  return (
    <div aria-live="polite" className="pointer-events-none fixed inset-x-4 bottom-5 z-40 flex flex-col items-start gap-2 sm:inset-x-auto sm:left-6">
      <AnimatePresence>
        {items.map((t) => (
          <motion.div key={t.id} layout initial={{ y: 24 }} animate={{ y: 0 }} exit={{ y: 24, opacity: 0 }} transition={{ type: "spring", stiffness: 420, damping: 34 }}>
            <Glass radius={14} tint={0.72} className="px-4 py-3 text-15 font-medium">{t.message}</Glass>
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
}
