import { PAPER_URL } from "@/config";

const read = (name: string) => {
  const v = process.env[name]?.trim();
  if (!v) throw new Error(`${name} is not set`);
  return v;
};

export const env = {
  get alpacaUrl() {
    const url = read("ALPACA_BASE_URL").replace(/\/$/, "");
    if (url !== PAPER_URL) throw new Error("ALPACA_BASE_URL is not the paper trading address. Refusing to start.");
    return url;
  },
  get alpacaKey() { return read("ALPACA_KEY_ID"); },
  get alpacaSecret() { return read("ALPACA_SECRET_KEY"); },
  get geminiKey() { return read("GEMINI_API_KEY"); },
  get mailAddress() { return read("MAIL_ADDRESS"); },
  get mailPassword() { return read("MAIL_APP_PASSWORD").replace(/\s/g, ""); },
  get karthik() { return read("KARTHIK_EMAIL").toLowerCase(); },
  get supabaseUrl() { return read("NEXT_PUBLIC_SUPABASE_URL"); },
  get supabaseKey() { return read("SUPABASE_SERVICE_ROLE_KEY"); },
  get cronSecret() { return read("CRON_SECRET"); },
  get adminSecret() { return read("ADMIN_SECRET"); },
  get appUrl() {
    const host = process.env.APP_BASE_URL || (process.env.VERCEL_PROJECT_PRODUCTION_URL && `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`);
    return (host || "http://localhost:3000").replace(/\/$/, "");
  },
  // Anything other than an explicit "false" keeps the system in dry run.
  get dryRun() { return process.env.DRY_RUN?.trim() !== "false"; },
  get tradingEnabled() { return process.env.TRADING_ENABLED?.trim() === "true"; },
};
