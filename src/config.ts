export const PAPER_URL = "https://paper-api.alpaca.markets";
export const DATA_URL = "https://data.alpaca.markets";

export const SECTORS = [
  "Communication Services", "Consumer Discretionary", "Consumer Staples", "Energy", "Financials", "Health Care",
  "Industrials", "Information Technology", "Materials", "Real Estate", "Utilities",
] as const;

/** Limits Karthik can change by email. Everything else in this file is fixed in code. */
export interface Rules {
  max_position_pct: number;
  stop_loss_pct: number;
  take_profit_pct: number;
  max_hold_days: number;
  cash_reserve_pct: number;
  sector_cap_pct: number;
  max_positions: number;
  excluded_sectors: string[];
  excluded_symbols: string[];
  allowed_universe: string[] | null;
  excluded_event_types: string[];
  excluded_sources: string[];
  min_score: number;
  min_price: number;
  max_new_positions_per_day: number | null;
  entry_start_et: string;
  entry_end_et: string;
  close_all_by: string | null;
  report_time_ist: string;
  trading_paused: boolean;
  /** Conditions with no numeric field. They are put to the model with every decision. */
  extra_conditions: string[];
}

export const BASE_RULES: Rules = {
  max_position_pct: 10,
  stop_loss_pct: 5,
  take_profit_pct: 10,
  max_hold_days: 3,
  cash_reserve_pct: 5,
  sector_cap_pct: 40,
  max_positions: 10,
  excluded_sectors: [],
  excluded_symbols: [],
  allowed_universe: null,
  excluded_event_types: [],
  excluded_sources: [],
  min_score: 55,
  min_price: 10,
  max_new_positions_per_day: null,
  entry_start_et: "09:45",
  entry_end_et: "15:30",
  close_all_by: null,
  report_time_ist: "19:30",
  trading_paused: false,
  extra_conditions: [],
};

/** New positions aim for 95% of the cap (9.5% of equity under a 10% cap), so a small rise does not breach it. */
export const TARGET_OF_CAP = 0.95;
export const FULL_SIZE_TRUST = 0.75;

export const PACE = {
  target: 20,
  projectionFloor: 22,
  reducedSizePct: 7,
  maxPositions: 13,
  minScore: 50,
  scoreFloor: 45,
} as const;

export const TRAIL_START_PCT = 5;
export const TRAIL_PCT = 4;
export const CHASE_LIMIT_PCT = 7;
export const DAILY_PAUSE_PCT = 5;
export const KILL_PCT = 12;
export const NEWS_EXIT_CONFIDENCE = 60;
export const ENTRY_TIMEOUT_MIN = 5;
/** Time exits start this long before the close: 3:40 pm ET on a normal day, done by 3:45. */
export const TIME_EXIT_MIN_BEFORE_CLOSE = 20;
export const NEWS_MAX_AGE_HOURS = 24;
export const CLUSTER_HOURS = 6;
export const MIN_DOLLAR_VOLUME = 50_000_000;

export const PILOT_LAST_DAY = "2026-12-18";
export const LAST_DAY_ENTRY_CUTOFF_ET = "12:00";

export const MODELS = {
  triage: ["gemini-3.5-flash-lite", "gemini-3.1-flash-lite"],
  decide: ["gemini-3.8-flash", "gemini-3.6-flash", "gemini-3.5-flash-lite"],
} as const;

/** List price in USD per million tokens, from ai.google.dev/gemini-api/docs/pricing on 14 Dec 2026. */
export const MODEL_PRICES: Record<string, { in: number; out: number }> = {
  "gemini-3.8-flash": { in: 0.75, out: 3.75 },
  "gemini-3.6-flash": { in: 0.75, out: 3.75 },
  "gemini-3.5-flash-lite": { in: 0.3, out: 2.5 },
  "gemini-3.1-flash-lite": { in: 0.25, out: 1.5 },
};

export const LONG_EVENTS = [
  "earnings_beat_and_raise", "guidance_raise", "acquisition_target", "buyback_large", "special_dividend",
  "fda_approval_or_positive_trial", "major_contract", "index_inclusion", "analyst_upgrade",
] as const;

export const NEVER_LONG_EVENTS = [
  "guidance_cut", "earnings_miss", "offering_or_dilution", "regulatory_action", "lawsuit", "executive_departure",
  "acquirer", "regular_dividend", "routine",
] as const;

export const EVENT_TYPES = [...LONG_EVENTS, ...NEVER_LONG_EVENTS] as const;
export type EventType = (typeof EVENT_TYPES)[number];

export const EVENT_LABELS: Record<EventType, string> = {
  earnings_beat_and_raise: "Beat earnings and raised forecast",
  guidance_raise: "Raised its forecast",
  acquisition_target: "Being acquired",
  buyback_large: "Large share buyback",
  special_dividend: "Special dividend",
  fda_approval_or_positive_trial: "Drug approval or positive trial",
  major_contract: "Major contract",
  index_inclusion: "Joining an index",
  analyst_upgrade: "Analyst upgrade",
  guidance_cut: "Cut its forecast",
  earnings_miss: "Missed earnings",
  offering_or_dilution: "Issuing new shares",
  regulatory_action: "Regulatory action",
  lawsuit: "Lawsuit",
  executive_departure: "Executive leaving",
  acquirer: "Buying another company",
  regular_dividend: "Regular dividend",
  routine: "Routine news",
};

export const SOURCE_LABELS: Record<string, string> = {
  sec_edgar: "SEC filing",
  press_release: "Company press release",
  alpaca_news: "Benzinga",
};
