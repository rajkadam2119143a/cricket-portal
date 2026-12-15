import { useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { Alert, Async, Dialog, Empty, SelectField, useToast } from "../ui";
import { useLoad } from "../../hooks/useLoad";
import { ApiFail, api, errMsg } from "../../lib/api";
import { ROLE_LABEL } from "../../lib/auth";
import type { Fixture, IndexEntry, Team } from "../../lib/domain";
import { validateGovernance, type Governance, type MemberRole } from "../../lib/engine/committee";
import { TOURNAMENT_STATUS_TEXT, fmtDateTime } from "../../lib/format";
import type { DirectoryUser, ManageData } from "../../lib/manageTypes";

/** Tournaments that can still be changed. Completed, archived and deleted ones are left out. */
const ASSIGNABLE = ["draft", "published", "in_progress"];
const DONE_MATCH: Fixture["status"][] = ["completed", "abandoned", "cancelled"];

const COMMITTEE_ROLES: { value: MemberRole; label: string }[] = [
  { value: "voting", label: "Voting member" },
  { value: "chair", label: "Chair - leads the committee" },
  { value: "observer", label: "Observer - can see, cannot vote" },
];
const committeeRoleText = (r: MemberRole) => COMMITTEE_ROLES.find((x) => x.value === r)?.label.split(" - ")[0] ?? r;

interface Result {
  kind: "success" | "error";
  title: string;
  text?: string;
}

interface PanelArgs {
  data: ManageData;
  reload: () => Promise<void>;
  person: DirectoryUser;
  people: DirectoryUser[];
}

export default function AssignDialog({ person, people, onClose }: { person: DirectoryUser; people: DirectoryUser[]; onClose: () => void }) {
  const closeBtn = (
    <button type="button" className="btn btn-secondary" onClick={onClose}>
      Close
    </button>
  );
  const supported = person.role === "scorekeeper" || person.role === "captain" || person.role === "committee";
  return (
    <Dialog open title={`Assign ${person.name}`} onClose={onClose} actions={closeBtn}>
      {supported ? (
        <Picker person={person} people={people} />
      ) : (
        <Alert kind="info">
          {ROLE_LABEL[person.role]}s manage the tournaments they create, so they cannot be assigned to a tournament here. To give someone else a job, add them as a scorekeeper, captain or committee member.
        </Alert>
      )}
    </Dialog>
  );
}

function Picker({ person, people }: { person: DirectoryUser; people: DirectoryUser[] }) {
  const state = useLoad(() => api.get<{ tournaments: IndexEntry[] }>("/dashboard"), []);
  const [tid, setTid] = useState("");
  return (
    <Async state={state}>
      {(d) => {
        const list = d.tournaments.filter((t) => ASSIGNABLE.includes(t.status));
        if (list.length === 0) {
          return (
            <Empty title="No tournament to assign to yet" action={<Link className="btn btn-primary" to="/dashboard/new">Create a tournament</Link>}>
              You need a tournament that is not finished or archived. Create one first, then come back here.
            </Empty>
          );
        }
        const chosen = list.find((t) => t.id === tid);
        return (
          <div className="stack">
            <p className="text-small" style={{ margin: 0 }}>
              {person.name} is {person.role === "committee" ? "a rules committee member" : `a ${ROLE_LABEL[person.role].toLowerCase()}`}.{" "}
              {person.role === "scorekeeper" && "Choose a tournament, then the matches they will score."}
              {person.role === "captain" && "Choose a tournament, then the team they captain."}
              {person.role === "committee" && "Choose a tournament, then add them to its committee."}
            </p>
            <SelectField
              label="Tournament"
              value={tid}
              onChange={setTid}
              placeholder="Choose a tournament"
              options={list.map((t) => ({ value: t.id, label: `${t.name} (${t.season}) - ${TOURNAMENT_STATUS_TEXT[t.status] ?? t.status}` }))}
              hint="Finished and archived tournaments are not listed."
            />
            {chosen && <TournamentPanel key={chosen.id} id={chosen.id} person={person} people={people} />}
          </div>
        );
      }}
    </Async>
  );
}

function TournamentPanel({ id, person, people }: { id: string; person: DirectoryUser; people: DirectoryUser[] }) {
  const state = useLoad(() => api.get<ManageData>(`/tournaments/${id}`), [id]);
  return (
    <div aria-live="polite">
      <Async state={state}>
        {(data) => {
          if (!data.canManage) return <Alert kind="warning">You can only view this tournament, so you cannot assign people to it.</Alert>;
          const args: PanelArgs = { data, reload: state.reload, person, people };
          return person.role === "scorekeeper" ? <ScorekeeperPanel {...args} /> : person.role === "captain" ? <CaptainPanel {...args} /> : <CommitteePanel {...args} />;
        }}
      </Async>
    </div>
  );
}

/* ---------- shared bits ---------- */
function ResultBlock({ result, tournamentId }: { result: Result | null; tournamentId: string }) {
  if (!result) return null;
  return (
    <Alert kind={result.kind} title={result.title}>
      {result.text && <p className="text-small" style={{ margin: 0 }}>{result.text}</p>}
      <p className="text-small" style={{ margin: 0 }}>
        <Link to={`/dashboard/t/${tournamentId}`}>Open tournament</Link>
      </p>
    </Alert>
  );
}

function SaveRow({ children }: { children: ReactNode }) {
  return <div className="cluster">{children}</div>;
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/* ---------- scorekeeper: matches ---------- */
function ScorekeeperPanel({ data, reload, person }: PanelArgs) {
  const toast = useToast();
  const tz = data.tournament.timezone;
  const teamName = (tid: string) => data.teams.find((t) => t.id === tid)?.name ?? "A team";
  const matches = data.fixtures.filter((f) => !DONE_MATCH.includes(f.status)).sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt));
  const [ticked, setTicked] = useState<Set<string>>(() => new Set(matches.filter((f) => !f.scorekeeperId || f.scorekeeperId === person.id).map((f) => f.id)));
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Result | null>(null);

  if (matches.length === 0) {
    return (
      <Empty title="No matches to score yet" action={<Link className="btn btn-secondary" to={`/dashboard/t/${data.tournament.id}`}>Open tournament</Link>}>
        This tournament has no matches that are still to be played. Add fixtures first, then come back.
      </Empty>
    );
  }

  const toggle = (fid: string, on: boolean) => {
    setResult(null);
    setTicked((s) => {
      const n = new Set(s);
      if (on) n.add(fid);
      else n.delete(fid);
      return n;
    });
  };
  const unassigned = matches.filter((f) => !f.scorekeeperId);
  const changes = matches.filter((f) => ticked.has(f.id) !== (f.scorekeeperId === person.id));

  const save = async () => {
    if (changes.length === 0) {
      setResult({ kind: "success", title: "Nothing to change", text: "The ticked matches already match what is saved." });
      return;
    }
    setBusy(true);
    setResult(null);
    let added = 0;
    let removed = 0;
    for (const f of changes) {
      const on = ticked.has(f.id);
      try {
        await api.patch(`/tournaments/${data.tournament.id}/fixtures/${f.id}`, { scorekeeperId: on ? person.id : null });
        if (on) added++;
        else removed++;
      } catch (e) {
        const text = `${errMsg(e)} Stopped at ${teamName(f.teamAId)} v ${teamName(f.teamBId)}.`;
        setResult({ kind: "error", title: `Saved ${added + removed} of ${changes.length} changes`, text });
        toast("Some changes were not saved.", "error");
        setBusy(false);
        await reload();
        return;
      }
    }
    const parts = [added ? `${person.name} now scores ${plural(added, "match", "matches")}` : "", removed ? `${plural(removed, "match was", "matches were")} taken off ${person.name}` : ""].filter(Boolean);
    setResult({ kind: "success", title: "Saved", text: `${parts.join(". ")}.` });
    toast("Scorekeeper assignments saved.", "success");
    setBusy(false);
    await reload();
  };

  return (
    <div className="stack">
      <fieldset>
        <legend>Matches {person.name} will score</legend>
        <div className="cluster assign-tools">
          <button type="button" className="btn btn-secondary btn-sm" disabled={unassigned.length === 0 || busy} onClick={() => { setResult(null); setTicked((s) => new Set([...s, ...unassigned.map((f) => f.id)])); }}>
            Select all unassigned ({unassigned.length})
          </button>
          <button type="button" className="btn btn-secondary btn-sm" disabled={ticked.size === 0 || busy} onClick={() => { setResult(null); setTicked(new Set()); }}>
            Clear all
          </button>
        </div>
        <ul className="assign-list">
          {matches.map((f) => {
            const mine = f.scorekeeperId === person.id;
            const other = f.scorekeeperId && !mine;
            return (
              <li key={f.id}>
                <label className="check">
                  <input type="checkbox" checked={ticked.has(f.id)} disabled={busy} onChange={(e) => toggle(f.id, e.target.checked)} />
                  <span>
                    {teamName(f.teamAId)} v {teamName(f.teamBId)} - {fmtDateTime(f.scheduledAt, tz)}
                    <span className="hint">
                      {mine ? "Already assigned to " + person.name + ". Untick to take them off." : other ? `Scorekeeper now: ${f.scorekeeperName ?? "someone else"}. Ticking replaces them.` : "No scorekeeper yet."}
                    </span>
                  </span>
                </label>
              </li>
            );
          })}
        </ul>
      </fieldset>
      <SaveRow>
        <button type="button" className="btn btn-primary" onClick={() => void save()} disabled={busy}>
          {busy ? "Saving..." : "Save assignments"}
        </button>
        <span className="text-small muted">{plural(changes.length, "change", "changes")} to save</span>
      </SaveRow>
      <ResultBlock result={result} tournamentId={data.tournament.id} />
    </div>
  );
}

/* ---------- captain: team ---------- */
function CaptainPanel({ data, reload, person, people }: PanelArgs) {
  const toast = useToast();
  const teams = data.teams.filter((t) => t.status === "active");
  const current = teams.find((t) => t.captainUserId === person.id);
  const [choice, setChoice] = useState(current?.id ?? "");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const nameOf = (uid?: string) => (uid ? people.find((p) => p.id === uid)?.name ?? "another account" : "");

  if (teams.length === 0) {
    return (
      <Empty title="No teams yet" action={<Link className="btn btn-secondary" to={`/dashboard/t/${data.tournament.id}`}>Open tournament</Link>}>
        Add the teams to this tournament first, then come back to choose a captain.
      </Empty>
    );
  }

  const chosenTeam = teams.find((t) => t.id === choice);
  const replaces = chosenTeam?.captainUserId && chosenTeam.captainUserId !== person.id ? nameOf(chosenTeam.captainUserId) : "";
  const unchanged = choice === (current?.id ?? "");

  const save = async () => {
    if (unchanged) {
      setResult({ kind: "success", title: "Nothing to change", text: "That is already how it is saved." });
      return;
    }
    setBusy(true);
    setResult(null);
    // Send the full current teams list, changing only captainUserId.
    const payload = data.teams.map((t): Team => {
      if (t.id === choice) return { ...t, captainUserId: person.id };
      if (t.captainUserId === person.id) {
        const { captainUserId: _drop, ...rest } = t;
        void _drop;
        return rest;
      }
      return t;
    });
    try {
      await api.put(`/tournaments/${data.tournament.id}/teams`, { teams: payload, expectedVersion: data.teamsVersion });
      setResult({ kind: "success", title: "Saved", text: chosenTeam ? `${person.name} is now captain of ${chosenTeam.name}.` : `${person.name} is no longer a captain in this tournament.` });
      toast("Captain saved.", "success");
    } catch (e) {
      const stale = e instanceof ApiFail && e.code === "STALE_VERSION";
      setResult({ kind: "error", title: "Could not save the captain", text: stale ? `${errMsg(e)} The latest teams have been loaded - press Save again.` : errMsg(e) });
    } finally {
      setBusy(false);
      await reload();
    }
  };

  return (
    <div className="stack">
      <fieldset>
        <legend>Team {person.name} captains</legend>
        <ul className="assign-list">
          {teams.map((t) => (
            <li key={t.id}>
              <label className="check">
                <input type="radio" name="assign-captain" checked={choice === t.id} disabled={busy} onChange={() => { setChoice(t.id); setResult(null); }} />
                <span>
                  {t.name}
                  <span className="hint">{t.captainUserId === person.id ? `${person.name} is the captain now.` : t.captainUserId ? `Captain now: ${nameOf(t.captainUserId)}.` : "No captain yet."}</span>
                </span>
              </label>
            </li>
          ))}
          <li>
            <label className="check">
              <input type="radio" name="assign-captain" checked={choice === ""} disabled={busy} onChange={() => { setChoice(""); setResult(null); }} />
              <span>No team<span className="hint">{current ? `Takes ${person.name} off ${current.name}.` : `${person.name} does not captain a team in this tournament.`}</span></span>
            </label>
          </li>
        </ul>
      </fieldset>
      {replaces && <Alert kind="warning">{replaces} is the captain of {chosenTeam?.name} now. They will be replaced by {person.name}.</Alert>}
      {current && choice !== current.id && choice !== "" && <p className="text-small muted" style={{ margin: 0 }}>{person.name} will no longer captain {current.name}.</p>}
      <SaveRow>
        <button type="button" className="btn btn-primary" onClick={() => void save()} disabled={busy}>
          {busy ? "Saving..." : "Save captain"}
        </button>
      </SaveRow>
      <ResultBlock result={result} tournamentId={data.tournament.id} />
    </div>
  );
}

/* ---------- committee: membership ---------- */
function CommitteePanel({ data, reload, person }: PanelArgs) {
  const toast = useToast();
  const t = data.tournament;
  const gov = t.committee;
  const member = gov.members.find((m) => m.userId === person.id);
  const [role, setRole] = useState<MemberRole>(member?.role ?? "voting");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const chair = gov.members.find((m) => m.role === "chair" && m.userId !== person.id);

  if (t.status !== "draft") {
    return (
      <div className="stack">
        <Alert kind="info" title="The committee is locked">
          The committee is shown publicly, so it can only be changed before a tournament is published.
          {member ? ` ${person.name} is on it as ${committeeRoleText(member.role).toLowerCase()}.` : ` ${person.name} is not on it.`}
        </Alert>
        <Link className="btn btn-secondary" to={`/dashboard/t/${t.id}`}>Open tournament</Link>
      </div>
    );
  }

  const apply = async (next: Governance, okText: string) => {
    setResult(null);
    const issues = validateGovernance(next);
    if (issues.length) {
      setResult({ kind: "error", title: "The committee would not be valid", text: `${issues[0]} Change the committee settings in the tournament first.` });
      return;
    }
    setBusy(true);
    try {
      await api.patch(`/tournaments/${t.id}`, { committee: next });
      setResult({ kind: "success", title: "Saved", text: okText });
      toast("Committee saved.", "success");
      await reload();
    } catch (e) {
      const issue = e instanceof ApiFail && Array.isArray(e.data.issues) && e.data.issues.length ? String(e.data.issues[0]) : errMsg(e);
      setResult({ kind: "error", title: "Could not save the committee", text: issue });
    } finally {
      setBusy(false);
    }
  };

  const save = () => {
    if (member && member.role === role) {
      setResult({ kind: "success", title: "Nothing to change", text: `${person.name} is already ${committeeRoleText(role).toLowerCase()}.` });
      return;
    }
    const members = gov.members.map((m) => (m.userId === person.id ? { ...m, role } : role === "chair" && m.role === "chair" ? { ...m, role: "voting" as const } : m));
    if (!member) members.push({ userId: person.id, name: person.name, role });
    void apply({ ...gov, members }, member ? `${person.name} is now ${committeeRoleText(role).toLowerCase()}.` : `${person.name} joined the committee as ${committeeRoleText(role).toLowerCase()}.`);
  };
  const remove = () => void apply({ ...gov, members: gov.members.filter((m) => m.userId !== person.id) }, `${person.name} was removed from the committee.`);

  return (
    <div className="stack">
      {member ? (
        <Alert kind="info">{person.name} is already on this committee as {committeeRoleText(member.role).toLowerCase()}. You can change their role or remove them.</Alert>
      ) : (
        <p className="text-small" style={{ margin: 0 }}>{person.name} is not on this committee yet.</p>
      )}
      <SelectField label="Role on the committee" value={role} onChange={(v) => { setRole(v as MemberRole); setResult(null); }} options={COMMITTEE_ROLES} hint={role === "chair" && chair ? `${chair.name} is the chair now and will become a voting member.` : "Chairs and voting members vote on rules. Observers can only watch."} />
      <SaveRow>
        <button type="button" className="btn btn-primary" onClick={save} disabled={busy}>
          {busy ? "Saving..." : member ? "Save role" : "Add to committee"}
        </button>
        {member && (
          <button type="button" className="btn btn-secondary" onClick={remove} disabled={busy}>
            Remove from committee
          </button>
        )}
      </SaveRow>
      <ResultBlock result={result} tournamentId={t.id} />
    </div>
  );
}
