import type { OfficialResult, Governance, Vote } from "./engine/committee";
import type { CaseType, OutcomeEffect, Ruleset } from "./engine/rules";
import type { Placements } from "./engine/placements";
import type { TournamentStats } from "./engine/awards";
import type { Standings } from "./engine/standings";
import type { Stage } from "./engine/placements";
import type { InningsState, MatchState, ProposedResult } from "./engine/types";
import type { LiveView } from "./engine/view";

/* Persisted document shapes (every document carries schemaVersion + version). */

export type Role = "admin" | "organizer" | "scorekeeper" | "committee" | "captain";
export const ROLES: Role[] = ["admin", "organizer", "scorekeeper", "committee", "captain"];

export interface PublicUser {
  id: string;
  email: string;
  name: string;
  role: Role;
  disabled?: boolean;
}

export type TournamentStatus = "draft" | "published" | "in_progress" | "completed" | "archived" | "deleted";
export type RetentionPolicy = "90d" | "1y" | "3y" | "indefinite";

export interface RulebookVersion {
  version: number;
  ruleset: Ruleset;
  approvedAt: string;
  proposalId: string | null;
  reason: string;
  scope: string;
  /** Matches that start at or after this time use this version. */
  effectiveFrom: string;
}

export interface RuleProposal {
  id: string;
  kind: "initial" | "amendment";
  ruleset: Ruleset;
  reason: string;
  scope: string;
  effectiveFrom: string;
  baseVersion: number | null;
  proposedBy: string;
  proposedByName: string;
  proposedAt: string;
  votes: Vote[];
  status: "pending" | "approved" | "rejected" | "withdrawn";
  decidedAt?: string;
  decisionReason?: string;
}

export interface Tournament {
  schemaVersion: 1;
  version: number;
  id: string;
  slug: string;
  name: string;
  season: string;
  description: string;
  organizerId: string;
  organizerName: string;
  coOrganizerIds: string[];
  visibility: "public" | "private";
  startDate: string;
  endDate: string;
  venues: string[];
  location: string;
  timezone: string;
  logoUrl?: string;
  bannerUrl?: string;
  status: TournamentStatus;
  setupStep: number;
  createdAt: string;
  updatedAt: string;
  startedAt?: string;
  completedAt?: string;
  rulebook: { draft: Ruleset; versions: RulebookVersion[]; proposals: RuleProposal[] };
  committee: Governance;
  retention: {
    policy: RetentionPolicy;
    recoveryDays: number;
    archivedAt?: string;
    expiresAt?: string | null;
    deletedAt?: string;
    purgeAfter?: string;
    notifiedAt?: string;
  };
}

export interface Player {
  id: string;
  fullName: string;
  displayName: string;
  jersey?: number | null;
  battingStyle?: string;
  bowlingStyle?: string;
  photoUrl?: string;
  rosterStatus: "active" | "inactive";
  externalId?: string;
  /** Private - never in public responses. */
  contact?: { email?: string; phone?: string };
}
export interface Team {
  id: string;
  name: string;
  shortCode: string;
  color?: string;
  badgeUrl?: string;
  captainUserId?: string;
  captainPlayerId?: string;
  status: "active" | "withdrawn";
  /** Private - never in public responses. */
  contact?: { name?: string; email?: string; phone?: string };
  players: Player[];
}
export interface TeamsDoc {
  schemaVersion: 1;
  version: number;
  teams: Team[];
}

export type FixtureStatus = "scheduled" | "toss_pending" | "live" | "innings_break" | "result_pending" | "completed" | "abandoned" | "postponed" | "cancelled";
export interface Fixture {
  id: string;
  teamAId: string;
  teamBId: string;
  scheduledAt: string;
  venue: string;
  stage: Stage;
  group?: string;
  round?: string;
  overs: number;
  scorekeeperId?: string;
  scorekeeperName?: string;
  status: FixtureStatus;
  winnerTeamId?: string | null;
  resultSummary?: string;
  resultType?: string;
}
export interface FixturesDoc {
  schemaVersion: 1;
  version: number;
  fixtures: Fixture[];
}

export interface DecisionCase {
  schemaVersion: 1;
  version: number;
  id: string;
  tournamentId: string;
  matchId: string;
  caseType: CaseType;
  ruleVersion: number;
  ruleRef: string;
  outcomeId: string;
  outcomeLabel: string;
  effect: OutcomeEffect;
  teamId: string | null;
  adjustmentPoints: number | null;
  notes: string;
  evidence: string;
  proposedBy: string;
  proposedByName: string;
  proposedAt: string;
  involvedUserIds: string[];
  status: "pending" | "approved" | "rejected" | "withdrawn" | "reopened";
  votes: Vote[];
  decidedAt?: string;
  finalReason?: string;
  /** The engine's calculated result at the time the case opened, kept beside the ruling. */
  originalCalculated: ProposedResult | null;
  history: { at: string; by: string; action: string; note?: string }[];
}

export interface MatchOfficials {
  umpires?: string;
  notes?: string;
}

export interface MatchDoc {
  schemaVersion: 1;
  version: number;
  id: string;
  tournamentId: string;
  teamAId: string;
  teamBId: string;
  scheduledAt: string;
  venue: string;
  stage: Stage;
  group?: string;
  overs: number;
  scorekeeperId?: string;
  status: FixtureStatus;
  toss: { winnerTeamId: string; decision: "bat" | "bowl" } | null;
  xi: Record<string, string[]>;
  officials: MatchOfficials;
  /** Ruleset snapshot used for this match (frozen at the toss). */
  rulesVersion: number | null;
  rules: Ruleset | null;
  rosterOverrides: { at: string; by: string; reason: string; playerIds: string[] }[];
  calculated: ProposedResult | null;
  official: OfficialResult | null;
  adjustments: { teamId: string; points: number; reason: string; caseId: string }[];
  correctionAuthorized: boolean;
  fieldingConfirmed: boolean;
  caseIds: string[];
  completedAt?: string;
  /** Frozen scorecard of the official innings (rebuildable from the event log). */
  final: { innings: InningsState[] } | null;
}

export interface Snapshot {
  schemaVersion: 1;
  matchId: string;
  /** = sequence number of the last event reflected in this snapshot. */
  version: number;
  state: MatchState;
  view: LiveView;
  recentKeys: Record<string, number>;
  updatedAt: string;
}

export interface DerivedDoc {
  schemaVersion: 1;
  tournamentId: string;
  computedAt: string;
  standings: Standings;
  groupStandings: { group: string; standings: Standings }[];
  stats: TournamentStats;
  placements: Placements;
  provisional: boolean;
}

export interface AuditEntry {
  id: string;
  at: string;
  actorId: string;
  actorName: string;
  action: string;
  target: string;
  reason?: string;
  detail?: Record<string, unknown>;
}

export interface IndexEntry {
  id: string;
  slug: string;
  name: string;
  season: string;
  status: TournamentStatus;
  visibility: "public" | "private";
  startDate: string;
  endDate: string;
  location: string;
  organizerId: string;
  updatedAt: string;
  champions?: string[];
}

export const MATCH_STATUS_LABEL: Record<FixtureStatus, string> = {
  scheduled: "Scheduled",
  toss_pending: "Toss pending",
  live: "Live",
  innings_break: "Innings break",
  result_pending: "Result pending committee",
  completed: "Completed",
  abandoned: "Abandoned",
  postponed: "Postponed",
  cancelled: "Cancelled",
};
