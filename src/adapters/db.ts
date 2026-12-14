import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { env } from "@/lib/env";

let client: SupabaseClient | undefined;

export const db = () => (client ??= createClient(env.supabaseUrl, env.supabaseKey, { auth: { persistSession: false } }));

/** Unwraps a Supabase result, or throws its error. */
export async function must<T>(q: PromiseLike<{ data: unknown; error: { message: string } | null }>): Promise<T> {
  const { data, error } = await q;
  if (error) throw new Error(`Database: ${error.message}`);
  return data as T;
}

export const note = (kind: string, message: string, tradeId?: number) =>
  must(db().from("activity").insert({ kind, message, trade_id: tradeId ?? null }));
