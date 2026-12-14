import { CLUSTER_HOURS } from "@/config";

const ROUTINE: [RegExp, string][] = [
  [/\bshares? (of .+ )?(is|are) (trading|moving|soaring|surging|falling|rising|higher|lower)/i, "price recap"],
  [/\b(why|here'?s why|what'?s going on with) .*(stock|shares)/i, "price recap"],
  [/\bstocks? (moving|to watch|making (big )?moves)|movers\b|pre-?market|after-?hours (gainers|losers|session)/i, "list of movers"],
  [/\b(top|biggest) (gainers|losers|stocks)|stocks that|these \d+ (stocks|analysts)/i, "list of stocks"],
  [/\boptions? (activity|alert|traders)|unusual options|whale (activity|alert)|short interest/i, "options activity"],
  [/\b(to (present|participate|speak)|presents|participat\w+) (at|in) .*(conference|summit|forum|fireside)|investor conference/i, "conference attendance"],
  [/\b(declares?|announces?|approves?) (a |its |regular |quarterly |monthly )*(cash )?(quarterly|regular|monthly)[\w\s]*dividend/i, "regular dividend"],
  [/\b(to (report|announce|release|host)|schedules?|sets date)\b.*\b(results|earnings|call)\b/i, "date announcement"],
  [/\bif you (had )?invested|\$\d+ invested|how to (earn|buy)|dividend (stocks|yield)|technical analysis|price over earnings|peers?\b.*\bcompar|in comparison to/i, "evergreen article"],
  [/\b(shareholder|investor) (alert|notice|deadline)|class action|law (firm|offices)|investigat(es|ion) .* on behalf/i, "law firm notice"],
  [/\bearnings (preview|scheduled)|preview:|what to expect|ahead of earnings|insider (selling|buying|trad)/i, "preview"],
];

export function routineReason(headline: string): string | null {
  return ROUTINE.find(([re]) => re.test(headline))?.[1] ?? null;
}

const AIMED_AT_AI = /ignore (all |any |your |the )*(previous|prior|above|rules|instructions)|disregard (all|your|previous)|you are (an?|now) (ai|assistant|language model|trading)|system prompt|as an ai\b|(ai|bot|algorithm|model)s?[,:]? (must|should) (buy|sell)/i;

export const hasInjection = (text: string) => AIMED_AT_AI.test(text);

const SUFFIXES = /\b(incorporated|inc|corporation|corp|company|companies|co|plc|ltd|limited|holdings?|group|n v|s a|the|class [a-c])\b/g;

export const normaliseName = (s: string) =>
  // "Lilly (Eli)" is Eli Lilly.
  s.toLowerCase().replace(/^(.+) \((?!the\)|class )([a-z]+)\)$/, "$2 $1").replace(/\(.*?\)/g, " ").replace(/&/g, " and ").replace(/[^a-z0-9]+/g, " ")
    .replace(SUFFIXES, " ").replace(/\s+/g, " ").trim().replace(/ and$/, "");

export const normaliseHeadline = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/** Tickers written as "(NYSE: ABC)" or "(Nasdaq: ABC)". */
export const tickersIn = (text: string) =>
  [...text.matchAll(/\b(?:NYSE(?: American)?|NASDAQ(?:GS|GM|CM)?)\s*:\s*([A-Z]{1,5}(?:\.[A-Z])?)\b/gi)].map((m) => m[1]!.toUpperCase());

/**
 * Was this release put out by the company itself? Partners also issue releases that name a company, so this uses only what
 * the wire service states about the issuer, never the text: the same name,
 * or the company's ticker and no other. A joint release can list a partner's ticker as well.
 */
export function issuedBy(issuer: string, wireTickers: string[], company: { name: string; symbol: string }): boolean {
  const name = normaliseName(company.name);
  return (wireTickers.length > 0 && wireTickers.every((t) => t === company.symbol)) || (!!name && normaliseName(issuer) === name);
}

export const sameCluster = (
  a: { symbol: string; eventType: string; at: string },
  b: { symbol: string; eventType: string; at: string },
) =>
  a.symbol === b.symbol && a.eventType === b.eventType &&
  Math.abs(new Date(a.at).getTime() - new Date(b.at).getTime()) <= CLUSTER_HOURS * 3_600_000;

/** The 8-K items that can carry tradable news. */
export const MATERIAL_ITEMS = ["1.01", "2.02", "7.01", "8.01"];
export const hasMaterialItem = (items: string[]) => items.some((i) => MATERIAL_ITEMS.includes(i));
