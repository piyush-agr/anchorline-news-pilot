import { GoogleGenAI } from "@google/genai";
import { z } from "zod";
import { MODEL_PRICES, MODELS } from "@/config";
import { env } from "@/lib/env";
import { db, must } from "./db";

let client: GoogleGenAI | undefined;

/** Models that just failed, and when to try them again. Saves every later question in the run from waiting on an overloaded one. */
const resting = new Map<string, number>();
const REST_MS = 5 * 60_000;
/** "Busy" clears quickly, unlike a timeout or a used-up quota. */
const BUSY_REST_MS = 30_000;

export class AiUnavailable extends Error {}

interface Ask<T extends z.ZodType> {
  purpose: string;
  tier: keyof typeof MODELS;
  system: string;
  prompt: string;
  schema: T;
  /** Returns a complaint to send back once, or null when the answer is acceptable. */
  check?: (v: z.infer<T>) => string | null;
}

/** Tries each model in turn. A model that is over its free quota is skipped for the next one. */
export async function ask<T extends z.ZodType>(a: Ask<T>): Promise<{ value: z.infer<T>; model: string; complaint: string | null }> {
  client ??= new GoogleGenAI({ apiKey: env.geminiKey, httpOptions: { timeout: 30_000 } });
  const { $schema: _unused, ...schema } = z.toJSONSchema(a.schema) as Record<string, unknown>;
  const problems: string[] = [];
  const awake = MODELS[a.tier].filter((m) => (resting.get(m) ?? 0) < Date.now());
  // Rested models go first, but a resting one is still better than no answer.
  const order = [...awake, ...[...MODELS[a.tier]].reverse().filter((m) => !awake.includes(m))];
  for (const model of order) {
    let complaint = "";
    let last: { value: z.infer<T>; complaint: string } | null = null;
    for (let attempt = 0; attempt < 2; attempt++) {
      const started = Date.now();
      let tokensIn = 0;
      let tokensOut = 0;
      let error: string | null = null;
      let value: z.infer<T> | undefined;
      try {
        const res = await client.models.generateContent({
          model,
          contents: complaint ? `${a.prompt}\n\nYour previous answer was rejected: ${complaint} Answer again.` : a.prompt,
          config: { systemInstruction: a.system, temperature: 0.1, responseMimeType: "application/json", responseJsonSchema: schema },
        });
        tokensIn = res.usageMetadata?.promptTokenCount ?? 0;
        tokensOut = (res.usageMetadata?.candidatesTokenCount ?? 0) + (res.usageMetadata?.thoughtsTokenCount ?? 0);
        const parsed = a.schema.safeParse(JSON.parse(res.text ?? ""));
        if (parsed.success) value = parsed.data;
        else error = `Wrong shape: ${parsed.error.issues[0]?.message}`;
      } catch (e) {
        error = e instanceof Error ? e.message.slice(0, 300) : "Unknown error";
      }
      const price = MODEL_PRICES[model] ?? { in: 0, out: 0 };
      await must(db().from("ai_calls").insert({
        model, purpose: a.purpose, tokens_in: tokensIn, tokens_out: tokensOut,
        cost_usd: (tokensIn * price.in + tokensOut * price.out) / 1e6, latency_ms: Date.now() - started, ok: !error, error,
      }));
      if (value !== undefined) {
        complaint = a.check?.(value) ?? "";
        if (!complaint) return { value, model, complaint: null };
        last = { value, complaint };
        continue;
      }
      problems.push(`${model}: ${error}`);
      if (/\b(429|403|404|500|503|504)\b|quota|exhausted|overloaded|unavailable|timed? ?out|deadline|abort/i.test(error ?? "")) {
        resting.set(model, Date.now() + (/\b503\b/.test(error ?? "") ? BUSY_REST_MS : REST_MS));
        break;
      }
      complaint = error ?? "The answer was not valid JSON.";
    }
    if (last) return { value: last.value, model, complaint: last.complaint };
  }
  throw new AiUnavailable(`No AI model answered. ${problems.at(-1) ?? ""}`);
}
