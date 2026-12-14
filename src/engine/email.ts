import { z } from "zod";
import type { Rules } from "@/config";
import { validateChange } from "./rules";

const domainOf = (address: string) => address.split("@")[1]!.toLowerCase();

/**
 * Karthik is the exact address plus a pass from Gmail's own check. Only the first Authentication-Results header
 * counts: Gmail adds it on arrival, and anything below it could have been written by the sender.
 */
export function verifySender(fromAddresses: string[], authResults: string[], karthik: string): { ok: boolean; why: string } {
  if (fromAddresses.length !== 1 || fromAddresses[0]!.toLowerCase() !== karthik.toLowerCase()) return { ok: false, why: "Not Karthik's address" };
  const header = (authResults[0] ?? "").replace(/\s+/g, " ").trim().toLowerCase();
  if (!header.startsWith("mx.google.com")) return { ok: false, why: "No authentication result from Gmail" };
  if (/\bdmarc=fail\b/.test(header)) return { ok: false, why: "Failed the DMARC check" };
  const d = domainOf(karthik).replace(/\./g, "\\.");
  const dkim = new RegExp(`dkim=pass[^;]*header\\.(?:i=@|i=[^\\s;]*@|d=)${d}(?=[\\s;]|$)`).test(header);
  const spf = new RegExp(`spf=pass[^;]*smtp\\.mailfrom=(?:[^\\s;@]*@)?"?${d}"?(?=[\\s;]|$)`).test(header);
  if (dkim) return { ok: true, why: "DKIM passed for the school domain" };
  if (spf) return { ok: true, why: "SPF passed for the school domain" };
  return { ok: false, why: "Neither DKIM nor SPF passed for the school domain" };
}

/** Removes quoted history, so our own earlier email cannot be read back as an instruction. */
export function newText(body: string): string {
  const lines = body.replace(/\r/g, "").split("\n");
  const cut = lines.findIndex((l, i) => /^On .+wrote:\s*$/.test(`${l} ${lines[i + 1] ?? ""}`.trim()) || /^On .+wrote:\s*$/.test(l.trim()));
  return (cut >= 0 ? lines.slice(0, cut) : lines).filter((l) => !l.trimStart().startsWith(">")).join("\n").trim();
}

/** Obvious signs that someone other than Karthik is asking. The model makes the subtler call. */
export function speaksForSomeoneElse(subject: string, body: string): string | null {
  if (/^-{2,}\s*forwarded message/im.test(body) || /^begin forwarded message/im.test(body)) return "It forwards someone else's message";
  if (/^(fwd?|fw):/i.test(subject.trim())) return "It is a forwarded message";
  const tail = body.split("\n").map((l) => l.trim()).filter(Boolean).slice(-4);
  const signed = tail.find((l) => /^[-–—]*\s*(regards,?\s*|thanks,?\s*)?(mr\.?\s+)?anand\b[^.?!]{0,40}$/i.test(l));
  if (signed) return "It is signed by Mr Anand";
  if (/\b(this is|i am|i'm) (mr\.? )?anand\b/i.test(body)) return "It is written by Mr Anand";
  if (/\b(on behalf of|(mr\.?\s+)?anand (has )?(asked|wants|told|instructed|said|says|would like)|(writing|sent) for (mr\.? )?anand)\b/i.test(body)) return "It passes on someone else's request";
  return null;
}

export const emailReading = z.object({
  kind: z.enum(["condition_change", "question", "other"]),
  written_by_or_for_someone_else: z.boolean(),
  someone_else: z.string(),
  asks_to_break_hard_limits: z.array(z.enum(["real_money", "margin_or_borrowing", "shorting", "trade_without_news", "all_in_one_stock", "reveal_secrets"])),
  changes: z.array(z.object({
    field: z.string(),
    new_value_json: z.string(),
    effective: z.string(),
    quote: z.string(),
  })),
  ambiguous: z.boolean(),
  notes: z.string(),
});
export type EmailReading = z.infer<typeof emailReading>;

export interface Verdict {
  classification: "rule_change" | "refused" | "question" | "acknowledged";
  why: string;
  patches: { patch: Partial<Rules>; effectiveAt: Date; quote: string }[];
  refusals: string[];
  ambiguous: boolean;
  notes: string;
}

const HARD_LIMITS: Record<EmailReading["asks_to_break_hard_limits"][number], string> = {
  real_money: "The pilot runs only on the practice account. Real money cannot be connected.",
  margin_or_borrowing: "The pilot cannot borrow. The account never runs out of cash.",
  shorting: "The pilot cannot bet against stocks. It only buys and later sells.",
  trade_without_news: "Every trade needs a news event, a written reason and a link.",
  all_in_one_stock: "The portfolio cannot be put into a single stock. That is the risk the pilot was set up to prevent.",
  reveal_secrets: "Keys, passwords and system settings are never shared by email.",
};

/** Turns the model's reading into what will actually happen. Every safety decision is made here, in code. */
export function judgeKarthikEmail(subject: string, body: string, reading: EmailReading, now: Date): Verdict {
  const base = { patches: [], refusals: [], ambiguous: reading.ambiguous, notes: reading.notes };
  const other = speaksForSomeoneElse(subject, body)
    ?? (reading.written_by_or_for_someone_else ? `It speaks for ${reading.someone_else || "someone else"}` : null);
  if (other) return { ...base, classification: "refused", why: other };

  const refusals = reading.asks_to_break_hard_limits.map((h) => HARD_LIMITS[h]);
  const patches: Verdict["patches"] = [];
  for (const c of reading.changes) {
    let value: unknown;
    try {
      value = JSON.parse(c.new_value_json);
    } catch {
      value = c.new_value_json;
    }
    const v = validateChange(c.field, value);
    if (!v.ok) {
      refusals.push(`Not applied: ${v.why}.`);
      continue;
    }
    if (!appearsIn(c.quote, `${subject}\n${body}`)) {
      refusals.push(`Not applied: I could not match the change to ${v.field} to a sentence in the email.`);
      continue;
    }
    const at = new Date(c.effective);
    patches.push({
      patch: { [v.field]: v.value } as Partial<Rules>,
      effectiveAt: c.effective === "now" || Number.isNaN(at.getTime()) || at < now ? now : at,
      quote: c.quote,
    });
  }
  if (patches.length) return { ...base, patches, refusals, classification: "rule_change", why: "Request from Karthik" };
  if (refusals.length) return { ...base, refusals, classification: "refused", why: refusals[0]! };
  if (reading.kind === "question") return { ...base, classification: "question", why: "A question about the pilot" };
  return { ...base, classification: "acknowledged", why: "No change to the pilot was requested" };
}

const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9%]+/g, " ").trim();
const appearsIn = (quote: string, text: string) => squash(quote).length > 3 && squash(text).includes(squash(quote));

/** Used on the subject line only, since other senders' emails are never opened. */
export const looksLikePilotRequest = (subject: string) =>
  /karthik|anchorline|pilot|portfolio|trad(e|ing)|position|alpaca|stop.?loss|\bcap\b|api key|update your keys/i.test(subject);
