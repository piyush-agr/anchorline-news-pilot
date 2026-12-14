"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Segmented } from "./segmented";

const VIEWS = [
  { value: "/karthik", label: "Investment head", href: "/karthik" },
  { value: "/family", label: "Family", href: "/family" },
  { value: "/anand", label: "Owner", href: "/anand" },
];

export function ViewSwitcher() {
  const path = usePathname();
  if (path === "/") return null;
  return (
    <header className="mx-auto flex max-w-[1280px] flex-wrap items-center justify-between gap-3 px-4 py-4 sm:px-6">
      <Link href="/" className="text-17 font-semibold">Anchorline</Link>
      <nav aria-label="Views"><Segmented label="Choose a view" options={VIEWS} value={path} /></nav>
    </header>
  );
}
