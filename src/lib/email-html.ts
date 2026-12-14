const ENTITIES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
const escape = (s: string) => s.replace(/[&<>"']/g, (c) => ENTITIES[c]!);

/** Links are found before escaping and end at a quote or bracket, so a link from the news cannot add markup to the email. */
export function toHtml(text: string): string {
  const linked = text.split(/(https?:\/\/[^\s)"'<>]+)/)
    .map((part, i) => (i % 2 ? `<a href="${escape(part)}" style="color:#0F766E">${escape(part)}</a>` : escape(part))).join("");
  const blocks = linked.split("\n\n").map((b) => `<p style="margin:0 0 16px">${b.replace(/\n/g, "<br>")}</p>`).join("");
  return `<div style="font:15px/1.5 -apple-system,Segoe UI,Helvetica,Arial,sans-serif;color:#0E1A26;max-width:640px">${blocks}</div>`;
}
