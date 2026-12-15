import type { DerivedDoc, Fixture, IndexEntry, Tournament } from "../../lib/domain";
import type { OfficialResult } from "../../lib/engine/committee";
import type { PotmResult } from "../../lib/engine/awards";
import type { Ruleset } from "../../lib/engine/rules";
import type { InningsState, ProposedResult } from "../../lib/engine/types";
import type { LiveView } from "../../lib/engine/view";

/* Response shapes of the public API (see server/routesPublic.ts). Only what the public pages read. */

export interface PublicPlayer {
  id: string;
  fullName: string;
  displayName: string;
  jersey: number | null;
  battingStyle?: string;
  bowlingStyle?: string;
}
export interface PublicTeam {
  id: string;
  name: string;
  shortCode: string;
  color?: string;
  status: "active" | "withdrawn";
  captainPlayerId?: string;
  players: PublicPlayer[];
}
export interface TeamMini {
  id: string;
  name: string;
  shortCode: string;
  color?: string;
}

export interface HomeItem {
  tournamentId: string;
  tournamentName: string;
  tournamentSlug: string;
  matchId: string;
  fixture: Fixture;
  teamA: TeamMini | null;
  teamB: TeamMini | null;
  view?: LiveView | null;
  updatedAt?: string | null;
}
export interface HomeResponse {
  tournaments: IndexEntry[];
  live: HomeItem[];
  upcoming: HomeItem[];
  results: HomeItem[];
  now: string;
}

export interface Ruling {
  matchId: string;
  caseType: string;
  outcomeLabel: string;
  ruleRef: string;
  reason: string;
  decidedAt?: string;
  teamId: string | null;
}
export interface TournamentResponse {
  tournament: Pick<Tournament, "id" | "slug" | "name" | "season" | "description" | "organizerName" | "visibility" | "startDate" | "endDate" | "venues" | "location" | "timezone" | "status" | "startedAt" | "completedAt"> & {
    retention: { policy: Tournament["retention"]["policy"]; archivedAt?: string; expiresAt: string | null };
  };
  rules: {
    version: number | null;
    ruleset: Ruleset;
    summary: { title: string; items: string[] }[];
    history: { version: number; approvedAt: string; reason: string; scope: string; effectiveFrom: string }[];
    draft?: boolean;
  };
  committee: {
    members: { name: string; role: "chair" | "voting" | "observer" }[];
    quorum: number;
    threshold: "majority" | "two_thirds" | "unanimous";
    chairCastingVote: boolean;
    allowAbstain: boolean;
    recuseInvolved: boolean;
  };
  teams: PublicTeam[];
  fixtures: Fixture[];
  derived: DerivedDoc | null;
  rulings: Ruling[];
  openCases: number;
}

export interface MatchRuling {
  caseType: string;
  outcomeLabel: string;
  ruleRef?: string;
  reason: string;
  decidedAt?: string;
}
export interface LiveResponse {
  matchId: string;
  tournament: { id: string; slug: string; name: string; timezone: string };
  status: string;
  scheduledAt: string;
  venue: string;
  overs: number;
  toss: { winnerTeamId: string; decision: "bat" | "bowl" } | null;
  teams: PublicTeam[];
  view: LiveView | null;
  version: number;
  updatedAt: string | null;
  official: OfficialResult | null;
  pendingCase: boolean;
  rulings: MatchRuling[];
  serverTime: string;
}
export interface ScorecardResponse {
  matchId: string;
  tournament: { id: string; slug: string; name: string };
  status: string;
  scheduledAt: string;
  venue: string;
  stage: string;
  toss: { winnerTeamId: string; decision: "bat" | "bowl" } | null;
  officials: { umpires?: string; notes?: string };
  xi: Record<string, string[]>;
  teams: PublicTeam[];
  innings: InningsState[];
  calculated: ProposedResult | null;
  official: OfficialResult | null;
  rulings: MatchRuling[];
  potm: Pick<PotmResult, "winners" | "provisional" | "provisionalReason" | "table" | "explanation"> | null;
  rulesVersion: number | null;
  adjustments: { teamId: string; points: number; reason: string }[];
  serverTime: string;
}

/** Match statuses for which scores can still change. */
export const ACTIVE_STATUSES = ["live", "innings_break", "toss_pending", "scheduled", "result_pending"];
