// Buys one share with a stop and target in the TEST account, checks the orders, sells it, and checks nothing is left.
import { alpaca, flatten, isActive, wait } from "@/adapters/alpaca";
import { BASE_RULES } from "@/config";
import { bracketPrices } from "@/engine/exits";

const key = process.env.ALPACA_TEST_KEY_ID?.trim();
const secret = process.env.ALPACA_TEST_SECRET_KEY?.trim();
if (!key || !secret) throw new Error("ALPACA_TEST_KEY_ID and ALPACA_TEST_SECRET_KEY are not set");
if (key === process.env.ALPACA_KEY_ID?.trim()) throw new Error("The test key is the graded account's key. Refusing to run.");
const broker = alpaca({ key, secret });
const symbol = "KO";

if (!(await broker.clock()).is_open) throw new Error("The US market is closed. Run this after 8:00 pm India time.");
if (await broker.positionQty(symbol)) throw new Error(`The test account already holds ${symbol}`);

const quote = (await broker.snapshots([symbol]))[symbol]?.latestTrade?.p;
if (!quote) throw new Error("No price");
const limit = Math.round(quote * 1.003 * 100) / 100;
const { stop, target } = bracketPrices(limit, BASE_RULES);
const id = `TEST-${Date.now()}`;
const sent = await broker.submit({
  symbol, qty: "1", side: "buy", type: "limit", limit_price: String(limit), time_in_force: "gtc", order_class: "bracket",
  client_order_id: `${id}-entry`, stop_loss: { stop_price: String(stop) }, take_profit: { limit_price: String(target) },
});
let order = sent;
for (let i = 0; i < 20 && order.status !== "filled"; i++) {
  await wait(1500);
  order = await broker.order(sent.id);
}
if (order.status !== "filled") {
  await broker.cancel(sent.id);
  throw new Error(`Not filled: ${order.status}. Cancelled.`);
}
console.log(`Bought 1 ${symbol} at ${order.filled_avg_price}`);
for (const leg of (await broker.order(sent.id)).legs ?? []) console.log(`  ${leg.type} sell, ${leg.status}, at ${leg.stop_price ?? leg.limit_price}`);

for (const o of flatten(await broker.orders({ status: "open", symbol }))) if (isActive(o)) await broker.cancel(o.id);
await wait(2000);
let exit = await broker.submit({ symbol, qty: "1", side: "sell", type: "market", time_in_force: "day", client_order_id: `${id}-exit` });
for (let i = 0; i < 20 && exit.status !== "filled"; i++) {
  await wait(1500);
  exit = await broker.order(exit.id);
}
const left = await broker.positionQty(symbol);
const open = flatten(await broker.orders({ status: "open", symbol })).filter(isActive).length;
if (exit.status !== "filled" || left || open) throw new Error(`Not clean: exit ${exit.status}, ${left} shares, ${open} open orders`);
console.log(`Sold at ${exit.filled_avg_price}. No shares and no orders left. Round trip works.`);
