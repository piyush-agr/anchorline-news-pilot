import { currentFilings, filingText, recentFilings } from "@/adapters/edgar";
import { fedNews, pressReleases, releaseText } from "@/adapters/rss";
import { hasMaterialItem } from "@/engine/news";
import { universeByCik } from "@/lib/universe";

const since = new Date(Date.now() - 20 * 3_600_000);
const filings = (await Promise.all((["8-K", "6-K"] as const).map((f) => currentFilings(f, since)))).flat();
const ours = filings.filter((f) => universeByCik.has(f.cik) && (f.form.startsWith("6-K") || hasMaterialItem(f.items)));
console.log(`SEC: ${filings.length} filings, ${ours.length} from companies we follow with material items`);
for (const f of ours.slice(0, 5)) {
  const t = await filingText(f);
  console.log(`  ${f.company} ${f.items.join(",")} ${t.url}\n    ${t.text.length} chars: ${t.text.slice(0, 160)}`);
}
console.log(`Apple filings in 30 days: ${(await recentFilings(320193, new Date(Date.now() - 30 * 86_400_000))).length}`);
const pr = await pressReleases(since);
console.log(`PR Newswire: ${pr.items.length} releases, errors: ${pr.errors.join("; ") || "none"}`);
if (pr.items[0]) console.log(`  ${pr.items[0].company}: ${(await releaseText(pr.items[0].url)).slice(0, 200)}`);
console.log(`Federal Reserve: ${(await fedNews(new Date(Date.now() - 14 * 86_400_000))).map((f) => f.headline).slice(0, 4).join(" | ")}`);
