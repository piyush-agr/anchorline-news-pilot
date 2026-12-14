import { ImapFlow } from "imapflow";
import { simpleParser } from "mailparser";
import nodemailer from "nodemailer";
import { verifySender } from "@/engine/email";
import { env } from "@/lib/env";
import { db, must } from "./db";

const FOOTER = "Anchorline news pilot. Practice account only, no real money.";

const escape = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

const toHtml = (text: string) => {
  const blocks = escape(text).replace(/https?:\/\/[^\s)]+/g, (u) => `<a href="${u}" style="color:#0F766E">${u}</a>`).split("\n\n")
    .map((b) => `<p style="margin:0 0 16px">${b.replace(/\n/g, "<br>")}</p>`).join("");
  return `<div style="font:15px/1.5 -apple-system,Segoe UI,Helvetica,Arial,sans-serif;color:#0E1A26;max-width:640px">${blocks}</div>`;
};

const transport = () => nodemailer.createTransport({
  host: "smtp.gmail.com", port: 465, secure: true, auth: { user: env.mailAddress, pass: env.mailPassword },
});

export const checkSmtp = () => transport().verify();

interface Outgoing {
  kind: string;
  /** The same key is never sent twice. */
  dedupeKey: string;
  subject: string;
  text: string;
  replyTo?: { messageId: string };
}

/** Sends to Karthik and nobody else. There is no recipient argument on purpose. */
export async function sendToKarthik(m: Outgoing): Promise<"sent" | "already sent"> {
  const text = `${m.text.trim()}\n\n${FOOTER}`;
  const { data: row, error } = await db().from("emails_out").insert({
    kind: m.kind, dedupe_key: m.dedupeKey, subject: m.subject, body_text: text, body_html: toHtml(text), in_reply_to: m.replyTo?.messageId ?? null, status: "sending",
  }).select("id").single();
  let id = row?.id as number | undefined;
  if (error) {
    const prior = await must<{ id: number; status: string }[]>(db().from("emails_out").select("id,status").eq("dedupe_key", m.dedupeKey));
    if (prior[0]?.status !== "failed") return "already sent";
    id = prior[0].id;
    await must(db().from("emails_out").update({ subject: m.subject, body_text: text, body_html: toHtml(text), status: "sending" }).eq("id", id));
  }
  try {
    const info = await transport().sendMail({
      from: { name: "Anchorline news pilot", address: env.mailAddress }, to: env.karthik, subject: m.subject, text, html: toHtml(text),
      ...(m.replyTo && { inReplyTo: m.replyTo.messageId, references: [m.replyTo.messageId] }),
    });
    await must(db().from("emails_out").update({ status: "sent", message_id: info.messageId, error: null }).eq("id", id!));
    return "sent";
  } catch (e) {
    await must(db().from("emails_out").update({ status: "failed", error: e instanceof Error ? e.message.slice(0, 300) : "Unknown" }).eq("id", id!));
    throw e;
  }
}

/** Tries again with anything that failed to send in the last 12 hours. */
export async function resendFailed(): Promise<number> {
  const rows = await must<{ kind: string; dedupe_key: string; subject: string; body_text: string; in_reply_to: string | null }[]>(
    db().from("emails_out").select("*").eq("status", "failed").gte("created_at", new Date(Date.now() - 12 * 3_600_000).toISOString()));
  for (const r of rows) {
    await sendToKarthik({
      kind: r.kind, dedupeKey: r.dedupe_key, subject: r.subject, text: r.body_text.replace(FOOTER, ""),
      replyTo: r.in_reply_to ? { messageId: r.in_reply_to } : undefined,
    });
  }
  return rows.length;
}

export interface Incoming {
  uid: number;
  fromAddress: string;
  subject: string;
  receivedAt: Date;
  /** Null for everyone but Karthik's address: those messages are never opened. */
  full: { body: string; messageId: string; verified: boolean; why: string } | null;
}

function imap() {
  return new ImapFlow({ host: "imap.gmail.com", port: 993, secure: true, auth: { user: env.mailAddress, pass: env.mailPassword }, logger: false });
}

/** Opens the inbox read-only, so nothing is ever marked read, moved or deleted. */
export async function readInbox(after: Date, seen: Set<number>): Promise<Incoming[]> {
  const client = imap();
  await client.connect();
  try {
    const lock = await client.getMailboxLock("INBOX", { readOnly: true, acquireTimeout: 20_000 });
    try {
      // IMAP searches by day, so the exact time is checked again below.
      const uids = (await client.search({ since: after }, { uid: true })) || [];
      const fresh = uids.filter((u) => !seen.has(u));
      if (!fresh.length) return [];
      const heads = await client.fetchAll(fresh, { uid: true, envelope: true, internalDate: true }, { uid: true });
      const out: Incoming[] = [];
      for (const h of heads) {
        const receivedAt = new Date(h.internalDate ?? h.envelope?.date ?? 0);
        if (receivedAt <= after) continue;
        const from = (h.envelope?.from ?? []).map((f) => (f.address ?? "").toLowerCase());
        const msg: Incoming = { uid: h.uid, fromAddress: from[0] ?? "unknown", subject: h.envelope?.subject ?? "", receivedAt, full: null };
        if (from.includes(env.karthik)) {
          const one = await client.fetchOne(String(h.uid), { source: true }, { uid: true });
          if (one && one.source) {
            const mail = await simpleParser(one.source);
            const auth = mail.headerLines.filter((l) => l.key === "authentication-results").map((l) => l.line.replace(/^authentication-results:\s*/i, ""));
            const check = verifySender(from, auth, env.karthik);
            msg.full = { body: mail.text ?? "", messageId: mail.messageId ?? "", verified: check.ok, why: check.why };
          }
        }
        out.push(msg);
      }
      return out;
    } finally {
      lock.release();
    }
  } finally {
    await client.logout().catch(() => client.close());
  }
}

export async function checkImap(): Promise<number> {
  const client = imap();
  await client.connect();
  try {
    const status = await client.status("INBOX", { messages: true });
    return status ? status.messages ?? 0 : 0;
  } finally {
    await client.logout().catch(() => client.close());
  }
}
