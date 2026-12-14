export interface Beta {
  alpha: number;
  beta: number;
}

export const mean = (b: Beta) => b.alpha / (b.alpha + b.beta);

export const learn = (b: Beta, win: boolean): Beta => (win ? { ...b, alpha: b.alpha + 1 } : { ...b, beta: b.beta + 1 });

/** Event priors start at an even 2–2 record. The multiplier is the win rate relative to even, held between 0.5 and 1.2. */
export const eventPrior = (start: number, b: Beta) => start * Math.min(1.2, Math.max(0.5, mean(b) / 0.5));
