import { XMLParser } from "fast-xml-parser";
import { tickersIn } from "@/engine/news";
import { htmlToText } from "./edgar";

export interface Release { url: string; headline: string; summary: string; company: string; at: string }

const FEEDS = [
  "https://www.prnewswire.com/rss/news-releases-list.rss",
  "https://www.prnewswire.com/rss/financial-services-latest-news/financial-services-latest-news-list.rss",
  "https://www.prnewswire.com/rss/financial-services-latest-news/earnings-list.rss",
  "https://www.prnewswire.com/rss/health-latest-news/health-latest-news-list.rss",
  "https://www.prnewswire.com/rss/consumer-technology-latest-news/consumer-technology-latest-news-list.rss",
];
const FED = "https://www.federalreserve.gov/feeds/press_all.xml";

const xml = new XMLParser({ ignoreAttributes: true, isArray: (n) => n === "item" });

async function get(url: string): Promise<string> {
  const res = await fetch(url, { headers: { "User-Agent": "AnchorlineNewsPilot/1.0" }, cache: "no-store", signal: AbortSignal.timeout(15_000) });
  if (!res.ok) throw new Error(`${new URL(url).hostname} returned ${res.status}`);
  return res.text();
}

async function read(url: string): Promise<Release[]> {
  const items = (xml.parse(await get(url)).rss?.channel?.item ?? []) as Record<string, any>[];
  return items.map((i) => ({
    url: String(i.link), headline: htmlToText(String(i.title)), summary: htmlToText(String(i.description ?? "")),
    company: String([i["dc:contributor"]].flat()[0] ?? ""), at: new Date(i.pubDate).toISOString(),
  }));
}

/** One broken feed should not hide the others, so failures come back as text. */
export async function pressReleases(since: Date): Promise<{ items: Release[]; errors: string[] }> {
  const results = await Promise.allSettled(FEEDS.map(read));
  const byUrl = new Map<string, Release>();
  const errors: string[] = [];
  for (const r of results) {
    if (r.status === "rejected") errors.push(`PR Newswire: ${r.reason}`);
    else for (const i of r.value) if (new Date(i.at) >= since) byUrl.set(i.url, i);
  }
  return { items: [...byUrl.values()], errors };
}

export const fedNews = async (since: Date) => (await read(FED)).filter((i) => new Date(i.at) >= since);

export async function releaseText(url: string): Promise<string> {
  const html = await get(url);
  const body = /<section[^>]*release-body[\s\S]*?<\/section>/i.exec(html)?.[0];
  if (!body) throw new Error("The release text was not found on the page");
  return htmlToText(body);
}

const WIRES = /^https:\/\/www\.(prnewswire|globenewswire)\.com\//;
/** Category pages that list many releases and change every few minutes. They are not proof of any one story. */
const LISTING = /businesswire\.com\/newsroom\/industry|prnewswire\.com\/news-releases\/.*-list\/?$/;
export const isListing = (url: string) => LISTING.test(url);
export const isWire = (url: string) => WIRES.test(url) && !isListing(url);

/** The full release, and the issuer as the wire service states it in the page's metadata. Throws if the page is not laid out as expected. */
export async function wireRelease(url: string): Promise<{ issuer: string; tickers: string[]; text: string }> {
  const html = await get(url);
  const head = html.slice(0, Math.max(0, html.search(/<\/head>/i)));
  const meta = (name: string) => htmlToText(new RegExp(`<meta name="${name}" content="([^"]*)"`, "i").exec(head)?.[1] ?? "");
  const globe = url.startsWith("https://www.globenewswire.com/");
  const section = globe ? html : /<section[^>]*release-body[\s\S]*?<\/section>/i.exec(html)?.[0] ?? "";
  const text = htmlToText(section);
  const start = globe ? text.indexOf("(GLOBE NEWSWIRE)") : 0;
  if (!text || start < 0) throw new Error("The release text was not found on the page");
  return { issuer: meta("author"), tickers: globe ? tickersIn(meta("ticker")) : [], text: text.slice(start) };
}

/** False when the page is definitely gone, or only lists many stories. Some publishers answer robots with 403 while opening fine in a browser. */
export async function linkOpens(url: string): Promise<boolean> {
  if (isListing(url)) return false;
  try {
    const res = await fetch(url, {
      headers: { "User-Agent": url.includes("sec.gov") ? `Anchorline News Pilot ${process.env.MAIL_ADDRESS ?? ""}` : "Mozilla/5.0 (compatible; AnchorlineNewsPilot/1.0)" },
      redirect: "follow", signal: AbortSignal.timeout(12_000),
    });
    return res.ok || [401, 403, 429].includes(res.status);
  } catch {
    return false;
  }
}
