import { useEffect } from "react";
import { Alert, Icon } from "../ui";
import { useLoad } from "../../hooks/useLoad";
import { api } from "../../lib/api";
import { TOURNAMENT_STATUS_TEXT } from "../../lib/format";
import type { Tournament } from "../../lib/domain";
import type { Ruleset } from "../../lib/engine/rules";
import type { DirectoryUser, ManageData } from "../../lib/manageTypes";

/** Archived and deleted tournaments are read-only. */
export const isLocked = (t: Tournament) => t.status === "archived" || t.status === "deleted";

export function LockedBanner({ tournament }: { tournament: Tournament }) {
  if (!isLocked(tournament)) return null;
  return (
    <Alert kind="warning" title={tournament.status === "archived" ? "This tournament is archived and read-only" : "This tournament has been deleted"}>
      {tournament.status === "archived" ? "Restore it from the Lifecycle tab if you need to change anything." : "Restore it from the Lifecycle tab before the recovery window ends."}
    </Alert>
  );
}

export function TournamentStatusTag({ status }: { status: Tournament["status"] }) {
  const cls = status === "published" ? "tag--ok" : status === "in_progress" ? "tag--live" : status === "completed" || status === "archived" ? "tag--done" : status === "deleted" ? "tag--danger" : "tag--warn";
  const icon = status === "published" ? "check" : status === "in_progress" ? "live" : status === "completed" ? "trophy" : status === "archived" ? "lock" : status === "deleted" ? "x" : "clock";
  return (
    <span className={`tag ${cls}`}>
      <Icon name={icon} />
      {TOURNAMENT_STATUS_TEXT[status] ?? status}
    </span>
  );
}

/** People who can be picked as captains, scorekeepers or committee members (organizer/admin only endpoint). */
export function useUsers() {
  const s = useLoad(() => api.get<{ users: DirectoryUser[] }>("/users"), []);
  const users = (s.data?.users ?? []).filter((u) => !u.disabled);
  return { users, loading: s.loading, error: s.error };
}

/** Tell the wizard whether this step has unsaved edits. */
export function useReportDirty(dirty: boolean, onDirty?: (d: boolean) => void) {
  useEffect(() => {
    onDirty?.(dirty);
    return () => onDirty?.(false);
  }, [dirty, onDirty]);
}

/** The ruleset the server applies for roster/fixture limits: the active approved version, else the draft. */
export function currentRules(data: ManageData): Ruleset {
  const v = data.tournament.rulebook.versions.find((x) => x.version === data.activeVersion);
  return v?.ruleset ?? data.tournament.rulebook.draft;
}
