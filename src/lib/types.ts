import type { Check } from "@/engine/gate";

export interface NewsLink { url: string; source: string; headline: string; at: string }

export interface NewsItem {
  id: number; source_id: string; external_id: string; url: string; headline: string; body: string; symbols: string[];
  published_at: string; status: string; drop_reason: string | null; attempts: number;
}

export interface Cluster {
  id: number; symbol: string; event_type: string; direction: string; first_published_at: string; headline: string;
  best_source_id: string; links: NewsLink[]; item_ids: number[]; decided: boolean; attempts: number;
}

export interface Candidate {
  id: number; cluster_id: number | null; kind: string; symbol: string; event_type: string; confidence: number | null;
  expected_move_pct: number | null; horizon_days: number | null; reason: string | null; evidence_quote: string | null;
  risks: string | null; source_id: string | null; source_trust: number | null; event_prior: number | null; score: number | null;
  news_url: string | null; headline: string | null; news_published_at: string | null; decision: string; rejected_by: string | null;
  rejection_reason: string | null; checks: Check[] | null; price_at_decision: number | null; model: string | null; created_at: string;
}

export interface Trade {
  id: number; code: string; candidate_id: number | null; symbol: string; company: string | null; sector: string; event_type: string;
  source_id: string; reason: string; evidence_quote: string | null; headline: string; news_url: string; links: NewsLink[];
  news_published_at: string | null; confidence: number; score: number; horizon_days: number | null; status: string; qty: number;
  entry_limit: number | null; submitted_at: string; entry_price: number | null; entry_at: string | null; stop_price: number | null;
  target_price: number | null; high_water: number | null; last_price: number | null; trailing: boolean; legs_set: boolean; order_seq: number;
  exit_intent: string | null; exit_price: number | null; exit_at: string | null; exit_reason: string | null; exit_note: string | null;
  pnl: number | null; pnl_pct: number | null; spy_entry: number | null; spy_exit: number | null; spy_return_pct: number | null;
  excess_pct: number | null; learned: boolean;
}

export interface Source { id: string; name: string; alpha: number; beta: number; wins: number; losses: number; start_trust: number }
export interface EventPrior { id: string; start_prior: number; alpha: number; beta: number; wins: number; losses: number }

export interface State {
  go_live_at: string | null; kill_switch: boolean; kill_reason: string | null; pause_day: string | null; pace_stage: 0 | 1 | 2 | 3;
  pace_note: string | null; start_equity: number; start_spy: number | null;
}

export interface EquityPoint { at: string; equity: number; cash: number; last_equity: number | null; spy: number; is_close: boolean }

export interface EmailOut { id: number; kind: string; subject: string; body_text: string; status: string; created_at: string; in_reply_to: string | null }
export interface EmailIn {
  id: number; from_address: string; subject: string | null; body: string | null; received_at: string; verified: boolean;
  verification: string | null; classification: string; action: string | null; asks_for_change: boolean;
}
export interface RulesRow { id: number; patch: Record<string, unknown>; effective_at: string; reason: string; quote: string | null; email_id: number | null; created_at: string }
export interface RunRow { id: number; job: string; started_at: string; finished_at: string | null; status: string; counts: Record<string, number | string>; errors: string[] }
export interface AiCall { at: string; model: string; purpose: string; tokens_in: number; tokens_out: number; cost_usd: number; ok: boolean }
