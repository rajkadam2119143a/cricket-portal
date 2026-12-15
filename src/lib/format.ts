import type { FixtureStatus } from "./domain";

export function fmtDateTime(iso: string | null | undefined, tz = "Asia/Kolkata", opts: Intl.DateTimeFormatOptions = {}): string {
  if (!iso) return "-";
  try {
    return new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: tz, ...opts }).format(new Date(iso));
  } catch {
    return iso;
  }
}
export function fmtDate(iso: string | null | undefined, tz = "Asia/Kolkata"): string {
  if (!iso) return "-";
  try {
    return new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeZone: tz }).format(new Date(iso));
  } catch {
    return iso;
  }
}
export const fmtTime = (iso: string | null | undefined, tz = "Asia/Kolkata") => fmtDateTime(iso, tz, { dateStyle: undefined, timeStyle: "short" });

/** "2026-02-01T10:00" for <input type="datetime-local"> (local to the browser). */
export const toLocalInput = (iso: string) => {
  const d = new Date(iso);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
};
export const fromLocalInput = (v: string) => new Date(v).toISOString();

export const STATUS_TEXT: Record<FixtureStatus, string> = {
  scheduled: "Scheduled",
  toss_pending: "Toss pending",
  live: "Live",
  innings_break: "Innings break",
  result_pending: "Result pending",
  completed: "Completed",
  abandoned: "Abandoned",
  postponed: "Postponed",
  cancelled: "Cancelled",
};

export const TOURNAMENT_STATUS_TEXT: Record<string, string> = { draft: "Draft", published: "Published", in_progress: "In progress", completed: "Completed", archived: "Archived", deleted: "Deleted" };

export const STAGE_TEXT: Record<string, string> = { league: "League", group: "Group", quarter_final: "Quarter-final", semi_final: "Semi-final", third_place: "Third place", final: "Final" };

export const fmtNum = (n: number | null | undefined, d = 2) => (n === null || n === undefined || !Number.isFinite(n) ? "-" : n.toFixed(d));
export const fmtNrr = (n: number, d = 3) => `${n > 0 ? "+" : ""}${n.toFixed(d)}`;
export const tournamentUrl = (slug: string) => `${window.location.origin}/t/${slug}`;

export interface TeamLite {
  id: string;
  name: string;
  shortCode: string;
  color?: string;
}
export interface PlayerLite {
  id: string;
  displayName: string;
  fullName?: string;
  jersey?: number | null;
}
export const teamIndex = <T extends TeamLite>(teams: T[]) => Object.fromEntries(teams.map((t) => [t.id, t])) as Record<string, T>;
export const playerIndex = (teams: { players: PlayerLite[] }[]) => Object.fromEntries(teams.flatMap((t) => t.players).map((p) => [p.id, p])) as Record<string, PlayerLite>;
export const playerName = (idx: Record<string, PlayerLite>, id: string | null | undefined) => (id ? (idx[id]?.displayName || idx[id]?.fullName || "Unknown player") : "-");
