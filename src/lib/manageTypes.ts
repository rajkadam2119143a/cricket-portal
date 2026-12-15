import type { Fixture, Team, Tournament } from "./domain";

/** Response of GET /api/tournaments/:id (organizer / staff view). */
export interface ManageData {
  tournament: Tournament;
  teams: Team[];
  teamsVersion: number;
  fixtures: Fixture[];
  fixturesVersion: number;
  canManage: boolean;
  activeVersion: number | null;
}

/** Props every panel inside the tournament manager receives. `reload` refetches GET /api/tournaments/:id. */
export interface PanelProps {
  data: ManageData;
  reload: () => Promise<void>;
}

/** Row from GET /api/users. */
export interface DirectoryUser {
  id: string;
  email: string;
  name: string;
  role: "admin" | "organizer" | "scorekeeper" | "committee" | "captain";
  disabled?: boolean;
}
