import { LONG_EVENTS } from "@/config";

export const score = (confidence: number, trust: number, prior: number) =>
  Math.round(Math.min(100, confidence * trust * prior) * 10) / 10;

export const movePct = (from: number, to: number) => ((to - from) / from) * 100;

export const isLongEvent = (e: string) => (LONG_EVENTS as readonly string[]).includes(e);

const normalise = (s: string) => s.toLowerCase().replace(/[^a-z0-9.%$]+/g, " ").replace(/\.(?=\s|$)/g, "").trim();

/** The quote must really be in the article. Guards against invented evidence. */
export function quoteIsReal(quote: string, text: string): boolean {
  const q = normalise(quote);
  return q.length >= 12 && normalise(text).includes(q);
}

const NUMBER_WORDS = [["first", "one"], ["second", "two"], ["third", "three"], ["fourth", "four"], ["fifth", "five"], ["six"], ["seven"], ["eight"], ["nine", "ninth"], ["ten"], ["eleven"], ["twelve", "twelfth"]];

/** Figures in the reason that the source text never mentions. */
export function inventedNumbers(reason: string, text: string): string[] {
  const grab = (s: string) => (s.match(/\d[\d,]*(?:\.\d+)?/g) ?? []).map((n) => String(Number(n.replace(/,/g, ""))));
  const known = new Set(grab(text));
  // "Third quarter" in the source supports "Q3" in the reason.
  const words = text.toLowerCase();
  NUMBER_WORDS.forEach((forms, i) => forms.some((w) => words.includes(w)) && known.add(String(i + 1)));
  return [...new Set(grab(reason))].filter((n) => !known.has(n));
}
