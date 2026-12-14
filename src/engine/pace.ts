import { PACE, type Rules } from "@/config";
import type { Session } from "@/lib/time";

export interface PaceState {
  stage: 0 | 1 | 2 | 3;
  projection: number;
  note: string;
}

/** Earliest stage each moment of the week allows. Stage 1 shrinks positions; 2 and 3 lower the score bar. */
function allowedStage(s: Session): PaceState["stage"] {
  if (s.today <= "2026-12-15") return s.today === "2026-12-15" && s.now >= "16:00" ? 1 : 0;
  if (s.today === "2026-12-16") return s.now >= "16:00" ? 3 : s.now >= "12:00" ? 2 : 1;
  return 3;
}

export function pace(completed: number, open: number, s: Session): PaceState {
  const projection = completed + open;
  const behind = projection < PACE.projectionFloor;
  const stage = behind ? allowedStage(s) : 0;
  const notes = {
    0: behind ? "Too early in the week to adjust." : `On course for ${projection} completed trades.`,
    1: `On course for ${projection} completed trades, below ${PACE.projectionFloor}. New positions are ${PACE.reducedSizePct}% of the portfolio so more fit.`,
    2: `On course for ${projection} completed trades, below ${PACE.projectionFloor}. New positions are ${PACE.reducedSizePct}% and the score needed is ${PACE.minScore}.`,
    3: `On course for ${projection} completed trades, below ${PACE.projectionFloor}. New positions are ${PACE.reducedSizePct}% and the score needed is ${PACE.scoreFloor}, the lowest allowed.`,
  };
  return { stage, projection, note: notes[stage] };
}

export interface Limits {
  targetPct: number;
  maxPositions: number;
  minScore: number;
}

/** The pace manager never loosens a limit Karthik set by email. */
export function limitsFor(rules: Rules, emailed: Set<keyof Rules>, stage: PaceState["stage"], targetOfCap: number): Limits {
  const base = { targetPct: rules.max_position_pct * targetOfCap, maxPositions: rules.max_positions, minScore: rules.min_score };
  if (stage === 0) return base;
  const bar = stage === 1 ? rules.min_score : stage === 2 ? PACE.minScore : PACE.scoreFloor;
  return {
    targetPct: Math.min(base.targetPct, PACE.reducedSizePct),
    maxPositions: emailed.has("max_positions") ? rules.max_positions : PACE.maxPositions,
    minScore: emailed.has("min_score") ? rules.min_score : Math.min(rules.min_score, bar),
  };
}
