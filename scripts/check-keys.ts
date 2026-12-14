// Read-only check of every service. Prints what works and what does not, never a key. Places no orders and sends no email.
import { GoogleGenAI } from "@google/genai";
import { alpaca } from "@/adapters/alpaca";
import { db, must } from "@/adapters/db";
import { checkImap, checkSmtp } from "@/adapters/mail";
import { MODELS } from "@/config";
import { env } from "@/lib/env";

let failed = 0;
async function check(name: string, run: () => Promise<string>) {
  try {
    console.log(`OK    ${name}: ${await run()}`);
  } catch (e) {
    failed++;
    console.log(`FAIL  ${name}: ${(e instanceof Error ? e.message : String(e)).slice(0, 200)}`);
  }
}
const describe = async (broker: ReturnType<typeof alpaca>) => {
  const [a, config, positions, orders] = await Promise.all([broker.account(), broker.configuration(), broker.positions(), broker.orders({ status: "all" })]);
  return { a, text: `${a.status}, $${a.equity.toLocaleString("en-US")}, ${positions.length} positions, ${orders.length} orders ever, margin multiplier ${config.max_margin_multiplier}, shorting ${config.no_shorting ? "off" : "on"}`, clean: a.equity === 100_000 && !positions.length && !orders.length };
};

await check("Alpaca, graded account", async () => {
  const { text, clean } = await describe(alpaca());
  if (!clean) throw new Error(`not a clean $100,000 account: ${text}`);
  return text;
});
await check("Alpaca, test account", async () => {
  const key = process.env.ALPACA_TEST_KEY_ID?.trim();
  const secret = process.env.ALPACA_TEST_SECRET_KEY?.trim();
  if (!key || !secret) throw new Error("ALPACA_TEST_KEY_ID and ALPACA_TEST_SECRET_KEY are not set");
  if (key === env.alpacaKey) throw new Error("this is the graded account's key; make a second paper account");
  return (await describe(alpaca({ key, secret }))).text;
});
await check("Alpaca news", async () => `${(await alpaca().news(new Date(Date.now() - 6 * 3_600_000))).length} stories in the last 6 hours`);
for (const model of new Set<string>([...MODELS.triage, ...MODELS.decide])) {
  await check(`Gemini ${model}`, async () => {
    const r = await new GoogleGenAI({ apiKey: env.geminiKey, httpOptions: { timeout: 25_000 } }).models.generateContent({ model, contents: "Reply with the word ready." });
    return (r.text ?? "").trim().slice(0, 40);
  });
}
await check("Gmail sending", async () => { await checkSmtp(); return "signed in, nothing sent"; });
await check("Gmail reading", async () => `signed in, inbox holds ${await checkImap()} messages`);
await check("Database", async () => `${(await must<unknown[]>(db().from("families").select("id"))).length} families seeded`);
console.log(failed ? `\n${failed} to fix.` : "\nEverything answers.");
process.exit(failed ? 1 : 0);
