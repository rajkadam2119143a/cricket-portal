import type { StandingRow } from "./standings";

/* Tournament champion / runner-up / third place, derived - never chosen. */

export type Stage = "league" | "group" | "quarter_final" | "semi_final" | "third_place" | "final";

export interface PlacementFixture {
  id: string;
  stage: Stage;
  teamAId: string;
  teamBId: string;
  /** null until the match has an official result. */
  finished: boolean;
  resolved: boolean;
  winnerTeamId: string | null;
  resultType: string | null;
}

export interface Placement {
  position: number;
  teamIds: string[];
  label: string;
  basis: string;
}

export interface Placements {
  placements: Placement[];
  champions: string[];
  provisional: boolean;
  notes: string[];
}

export function computePlacements(
  format: "round_robin" | "groups_knockout" | "knockout" | "manual",
  fixtures: PlacementFixture[],
  leagueRows: StandingRow[],
  extra: { leagueIncomplete: number; openCases: number },
): Placements {
  const notes: string[] = [];
  const placements: Placement[] = [];
  const pending = fixtures.filter((f) => !f.resolved && f.stage !== "third_place").length;
  let provisional = extra.openCases > 0 || pending > 0 || extra.leagueIncomplete > 0;
  if (extra.openCases) notes.push("A committee case is still open, so placements are provisional.");
  if (pending) notes.push(`${pending} fixture(s) have no final result yet.`);

  const final = fixtures.find((f) => f.stage === "final");
  const third = fixtures.find((f) => f.stage === "third_place");
  let champions: string[] = [];

  if (final) {
    if (final.resolved && final.finished) {
      if (final.winnerTeamId) {
        const loser = final.winnerTeamId === final.teamAId ? final.teamBId : final.teamAId;
        placements.push({ position: 1, teamIds: [final.winnerTeamId], label: "Champion", basis: "Winner of the final." });
        placements.push({ position: 2, teamIds: [loser], label: "Runner-up", basis: "Loser of the final." });
        champions = [final.winnerTeamId];
      } else {
        placements.push({ position: 1, teamIds: [final.teamAId, final.teamBId], label: "Co-champions", basis: `The final ended as "${final.resultType}" and the rulebook defines no further tie-break, so the title is shared.` });
        champions = [final.teamAId, final.teamBId];
      }
    } else notes.push("The final has not been completed - champion not yet decided.");
    if (third) {
      if (third.resolved && third.finished && third.winnerTeamId) {
        const l = third.winnerTeamId === third.teamAId ? third.teamBId : third.teamAId;
        placements.push({ position: 3, teamIds: [third.winnerTeamId], label: "Third place", basis: "Winner of the third-place match." });
        placements.push({ position: 4, teamIds: [l], label: "Fourth place", basis: "Loser of the third-place match." });
      } else if (third.resolved && third.finished) {
        placements.push({ position: 3, teamIds: [third.teamAId, third.teamBId], label: "Joint third", basis: "The third-place match had no winner." });
      }
    } else {
      const semis = fixtures.filter((f) => f.stage === "semi_final" && f.resolved && f.finished && f.winnerTeamId);
      if (semis.length >= 2) notes.push("No third-place match exists, so semi-final losers are not ranked separately.");
    }
  } else if (format === "round_robin" || format === "manual") {
    const top = leagueRows.filter((r) => r.rank === 1);
    const allDone = extra.leagueIncomplete === 0 && leagueRows.some((r) => r.played > 0);
    if (top.length && allDone) {
      champions = top.map((r) => r.teamId);
      for (const r of leagueRows) placements.push({ position: r.rank, teamIds: [r.teamId], label: r.rank === 1 ? (top.length > 1 ? "Shared first" : "Champion") : `Position ${r.rank}`, basis: r.explanation });
    } else notes.push("League matches are still to be completed - positions are provisional.");
    if (top.length === 1 && !allDone) provisional = true;
  } else {
    notes.push("No final fixture has been created yet.");
  }
  if (!champions.length) provisional = true;
  return { placements, champions, provisional, notes };
}
