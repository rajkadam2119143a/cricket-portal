import { useMemo, useState } from "react";
import { Alert, Async, Empty, TextField } from "../ui";
import { api } from "../../lib/api";
import { useLoad } from "../../hooks/useLoad";
import { fmtDateTime, teamIndex } from "../../lib/format";
import type { AuditEntry } from "../../lib/domain";
import type { PanelProps } from "../../lib/manageTypes";
import { humanize } from "./ruleText";
import "../../styles/rules.css";

const ACTION_TEXT: Record<string, string> = {
  "tournament.create": "Created the tournament",
  "tournament.update": "Edited tournament details",
  "tournament.publish": "Published the tournament",
  "tournament.complete": "Completed the tournament",
  "tournament.archive": "Archived the tournament",
  "tournament.restore": "Restored the tournament",
  "tournament.delete": "Deleted the tournament",
  "tournament.expire": "Retention period ended (removed automatically)",
  "tournament.export": "Exported tournament data",
  "retention.update": "Changed the retention settings",
  "rules.draft.save": "Saved a rulebook draft",
  "rules.propose": "Sent a rulebook to the committee",
  "rules.vote": "Voted on a rulebook",
  "rules.approved": "Rulebook approved",
  "rules.withdraw": "Withdrew a rulebook proposal",
  "teams.save": "Saved teams and rosters",
  "roster.import": "Imported a roster",
  "roster.override": "Overrode a roster check",
  "fixtures.create": "Created fixtures",
  "fixtures.generate": "Generated the fixture list",
  "fixture.update": "Changed a fixture",
  "fixture.delete": "Deleted a fixture",
  "match.complete": "Finished a match",
  "score.undo": "Undid a scored ball",
  "score.correction": "Corrected a scored ball",
  "score.correction.completed_match": "Corrected a scored ball after the match ended",
  "snapshot.rebuild": "Rebuilt a live scorecard",
  "standings.recalculate": "Recalculated standings and awards",
  "case.open": "Opened a committee case",
  "case.vote": "Voted on a committee case",
  "case.applied": "Committee ruling applied to the result",
  "case.withdraw": "Withdrew a committee case",
  "case.reopen": "Reopened a committee case",
};

const actionText = (a: string) => ACTION_TEXT[a] ?? a;

/** A short, readable summary of the extra details an entry carries. */
function detailText(d: AuditEntry["detail"]): string {
  if (!d) return "";
  const parts: string[] = [];
  for (const [k, v] of Object.entries(d)) {
    if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") parts.push(`${humanize(k.replace(/([A-Z])/g, " $1").toLowerCase())}: ${typeof v === "string" ? humanize(v).toLowerCase() : String(v)}`);
  }
  return parts.slice(0, 4).join("; ");
}

export default function AuditPanel({ data }: PanelProps) {
  const t = data.tournament;
  const state = useLoad(async () => (await api.get<{ entries: AuditEntry[] }>(`/tournaments/${t.id}/audit`)).entries, [t.id]);
  const [q, setQ] = useState("");
  const idx = useMemo(() => teamIndex(data.teams), [data.teams]);

  if (!data.canManage) return <Alert kind="info" title="Organizers only">The audit log can only be read by the tournament organizer.</Alert>;

  const targetText = (target: string): string => {
    if (target === t.id) return "The tournament";
    const f = data.fixtures.find((x) => target === `${t.id}_${x.id}` || target === x.id);
    if (f) return `Match: ${idx[f.teamAId]?.name ?? "Team A"} vs ${idx[f.teamBId]?.name ?? "Team B"}`;
    const p = t.rulebook.proposals.find((x) => x.id === target);
    if (p) return `Rulebook proposal (${p.kind === "initial" ? "initial" : "amendment"})`;
    return target;
  };

  return (
    <div className="stack rules">
      <p className="text-small text-muted">A permanent record of who did what. Entries cannot be edited or removed. Showing up to the 300 most recent entries.</p>
      <Async state={state}>
        {(entries) => {
          const rows = [...entries]
            .sort((a, b) => b.at.localeCompare(a.at))
            .map((e) => ({ e, action: actionText(e.action), target: targetText(e.target), detail: detailText(e.detail) }));
          const needle = q.trim().toLowerCase();
          const shown = needle ? rows.filter((r) => [r.action, r.e.action, r.target, r.e.target, r.e.actorName, r.e.reason ?? "", r.detail].some((s) => s.toLowerCase().includes(needle))) : rows;
          return (
            <>
              <div className="rules-audit-tools">
                <TextField label="Filter" value={q} onChange={setQ} type="search" placeholder="Search by person, action or match" hint={`${shown.length} of ${rows.length} entries`} />
                <button type="button" className="btn btn-secondary" onClick={() => void state.reload()}>Refresh</button>
              </div>
              {shown.length === 0 ? (
                <Empty title={rows.length ? "Nothing matches that filter" : "No activity recorded yet"}>
                  {rows.length ? "Try a different word, or clear the filter." : "Actions such as saving rules, scoring and committee votes appear here as they happen."}
                </Empty>
              ) : (
                <div className="table-wrap">
                  <table className="stackable">
                    <thead>
                      <tr>
                        <th>When</th>
                        <th>Who</th>
                        <th>What happened</th>
                        <th>About</th>
                        <th>Reason</th>
                      </tr>
                    </thead>
                    <tbody>
                      {shown.map(({ e, action, target, detail }) => (
                        <tr key={e.id}>
                          <td data-label="When" className="nowrap">{fmtDateTime(e.at, t.timezone)}</td>
                          <td data-label="Who">{e.actorName}</td>
                          <td data-label="What happened" className="cell-title">
                            {action}
                            {detail && <div className="text-caption text-muted">{detail}</div>}
                          </td>
                          <td data-label="About">{target}</td>
                          <td data-label="Reason">{e.reason || "-"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          );
        }}
      </Async>
    </div>
  );
}
