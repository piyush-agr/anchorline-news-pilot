import { XMLParser } from "fast-xml-parser";
import { env } from "@/lib/env";
import { wait } from "./alpaca";

export interface Filing { cik: number; accession: string; form: string; items: string[]; url: string; at: string; company: string }

let last = 0;

/** SEC asks for a contact address and at most 10 requests a second. This stays near 5. */
async function get(url: string, tries = 2): Promise<string> {
  // Takes its place in line before waiting, so calls made together still go out one by one.
  const turn = Math.max(Date.now(), last + 200);
  last = turn;
  await wait(turn - Date.now());
  try {
    const res = await fetch(url, {
      headers: { "User-Agent": `Anchorline News Pilot ${env.mailAddress}` }, cache: "no-store", signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) throw new Error(`SEC returned ${res.status}`);
    return await res.text();
  } catch (e) {
    if (tries > 1) return get(url, tries - 1);
    throw e;
  }
}

const xml = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: "@", isArray: (n) => n === "entry" });

export async function currentFilings(form: "8-K" | "6-K", since: Date): Promise<Filing[]> {
  const out: Filing[] = [];
  for (let start = 0; start < 1000; start += 100) {
    const feed = xml.parse(await get(
      `https://www.sec.gov/cgi-bin/browse-edgar?action=getcurrent&type=${form}&company=&dateb=&owner=include&start=${start}&count=100&output=atom`)).feed;
    const entries = (feed?.entry ?? []) as Record<string, any>[];
    for (const e of entries) {
      const cik = Number(/\((\d{10})\)/.exec(String(e.title))?.[1]);
      const accession = /accession-number=([\d-]+)/.exec(String(e.id))?.[1];
      if (!cik || !accession) continue;
      out.push({
        cik, accession, form: String(e.category?.["@term"] ?? form), url: String(e.link?.["@href"]), at: new Date(e.updated).toISOString(),
        company: String(e.title).replace(/^[^-]+-K[^-]*- /, "").replace(/ \(\d{10}\).*/, ""),
        items: [...String(e.summary?.["#text"] ?? e.summary).matchAll(/Item (\d\.\d\d)/g)].map((m) => m[1]!),
      });
    }
    const oldest = entries.at(-1)?.updated;
    if (entries.length < 100 || !oldest || new Date(oldest) < since) break;
  }
  return out.filter((f) => new Date(f.at) >= since);
}

export async function recentFilings(cik: number, since: Date): Promise<Filing[]> {
  const d = JSON.parse(await get(`https://data.sec.gov/submissions/CIK${String(cik).padStart(10, "0")}.json`));
  const r = d.filings.recent as Record<string, string[]>;
  return r.accessionNumber!.slice(0, 40).map((accession, i) => ({
    cik, accession, form: r.form![i]!, company: d.name as string, at: r.acceptanceDateTime![i]!, items: (r.items![i] ?? "").split(",").filter(Boolean),
    url: `https://www.sec.gov/Archives/edgar/data/${cik}/${accession.replace(/-/g, "")}/${accession}-index.htm`,
  })).filter((f) => ["8-K", "6-K"].includes(f.form) && new Date(f.at) >= since);
}

/** The press release attached to the filing (exhibit 99) if there is one, otherwise the filing itself. */
export async function filingText(f: Filing): Promise<{ text: string; url: string }> {
  const index = await get(f.url);
  const rows = [...index.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)].map((m) => m[1]!);
  const docs = rows.flatMap((row) => {
    const href = /href="(?:\/ix\?doc=)?(\/Archives\/[^"]+\.(?:htm|txt))"/i.exec(row)?.[1];
    const type = /<td[^>]*>\s*(EX-99[^<]*|8-K[^<]*|6-K[^<]*)\s*<\/td>/i.exec(row)?.[1]?.trim();
    return href && type ? [{ href: `https://www.sec.gov${href}`, type }] : [];
  });
  const main = docs.find((d) => /^EX-99/i.test(d.type)) ?? docs[0];
  if (!main) return { text: "", url: f.url };
  return { text: htmlToText(await get(main.href)), url: main.href };
}

export const htmlToText = (html: string) =>
  html
    .replace(/<(script|style|head|ix:header)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x([0-9a-f]{1,5});/gi, (_, hex) => `&#${parseInt(hex, 16)};`)
    .replace(/&nbsp;|&#160;/g, " ").replace(/&amp;/g, "&").replace(/&#8217;|&rsquo;|&#39;|&apos;/g, "'").replace(/&#822[01];|&[lr]dquo;|&quot;/g, '"')
    .replace(/&#821[12];|&[mn]dash;/g, "-").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&#\d+;|&\w+;/g, " ")
    .replace(/\s+/g, " ").trim();
