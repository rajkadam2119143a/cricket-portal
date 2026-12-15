/* Pure number helpers. Runs and legal balls are always integers; overs are
 * only ever a display string ("2.3" = 2 overs and 3 balls), never a float
 * used in a calculation. */

export function oversDisplay(legalBalls: number): string {
  const b = Math.max(0, Math.trunc(legalBalls));
  return `${Math.floor(b / 6)}.${b % 6}`;
}

/** Parses "2.3" into 15 legal balls. Returns null for invalid input (e.g. "2.6"). */
export function ballsFromOvers(text: string): number | null {
  const m = /^(\d+)(?:\.([0-5]))?$/.exec(text.trim());
  if (!m) return null;
  return Number(m[1]) * 6 + Number(m[2] ?? 0);
}

export function runRate(runs: number, legalBalls: number): number | null {
  return legalBalls > 0 ? (runs * 6) / legalBalls : null;
}

export function requiredRate(runsRequired: number, ballsRemaining: number): number | null {
  return ballsRemaining > 0 ? (Math.max(0, runsRequired) * 6) / ballsRemaining : null;
}

export function strikeRate(runs: number, ballsFaced: number): number | null {
  return ballsFaced > 0 ? (runs * 100) / ballsFaced : null;
}

export function economy(runsConceded: number, legalBalls: number): number | null {
  return legalBalls > 0 ? (runsConceded * 6) / legalBalls : null;
}

export function runsRequired(target: number | null, runs: number): number | null {
  return target === null ? null : Math.max(target - runs, 0);
}

export function fmt(n: number | null, decimals = 2): string {
  return n === null || !Number.isFinite(n) ? "-" : n.toFixed(decimals);
}

export function fmtSigned(n: number, decimals = 3): string {
  const s = n.toFixed(decimals);
  return n > 0 ? `+${s}` : s;
}

export function pct(n: number): string {
  return `${Math.round(n * 100)}%`;
}
