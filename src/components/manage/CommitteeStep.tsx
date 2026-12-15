import { useMemo, useState } from "react";
import { Alert, Card, Check, Icon, SelectField, TextField, useToast } from "../ui";
import { ApiFail, api, errMsg } from "../../lib/api";
import { ROLE_LABEL } from "../../lib/auth";
import { validateGovernance, type CommitteeMember, type Governance, type MemberRole } from "../../lib/engine/committee";
import type { PanelProps } from "../../lib/manageTypes";
import { LockedBanner, useReportDirty, useUsers } from "./shared";

const MEMBER_ROLES: { value: MemberRole; label: string }[] = [
  { value: "chair", label: "Chair - leads the committee" },
  { value: "voting", label: "Voting member" },
  { value: "observer", label: "Observer - can see, cannot vote" },
];
const THRESHOLDS: { value: Governance["threshold"]; label: string; explain: string }[] = [
  { value: "majority", label: "Simple majority", explain: "More than half of the eligible votes must approve." },
  { value: "two_thirds", label: "Two-thirds", explain: "At least two out of every three votes must approve." },
  { value: "unanimous", label: "Unanimous", explain: "Everyone eligible must approve. A single rejection stops the decision." },
];
const roleText = (r: MemberRole) => MEMBER_ROLES.find((x) => x.value === r)?.label.split(" - ")[0] ?? r;

export default function CommitteeStep({ data, reload, onDirty }: PanelProps & { onDirty?: (d: boolean) => void }) {
  const t = data.tournament;
  const gov = t.committee;
  const toast = useToast();
  const { users, error: usersError } = useUsers();
  const locked = t.status !== "draft" || !data.canManage;
  const initial = useMemo<Governance>(() => ({ ...gov, members: gov.members.map((m) => ({ ...m })) }), [gov]);
  const [g, setG] = useState<Governance>(initial);
  const [pick, setPick] = useState("");
  const [pickRole, setPickRole] = useState<MemberRole>("voting");
  const [busy, setBusy] = useState(false);
  const [issues, setIssues] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const dirty = useMemo(() => JSON.stringify(g) !== JSON.stringify(initial), [g, initial]);
  useReportDirty(dirty, onDirty);

  const live = validateGovernance(g);
  const voters = g.members.filter((m) => m.role !== "observer").length;
  const set = <K extends keyof Governance>(k: K, v: Governance[K]) => setG((x) => ({ ...x, [k]: v }));
  const available = users.filter((u) => !g.members.some((m) => m.userId === u.id));

  const addMember = () => {
    const u = users.find((x) => x.id === pick);
    if (!u) return;
    let role = pickRole;
    if (role === "chair" && g.members.some((m) => m.role === "chair")) role = "voting";
    set("members", [...g.members, { userId: u.id, name: u.name, role }]);
    setPick("");
  };
  const setRole = (id: string, role: MemberRole) =>
    set("members", g.members.map((m) => (m.userId === id ? { ...m, role } : role === "chair" && m.role === "chair" ? { ...m, role: "voting" as const } : m)));

  const save = async () => {
    setError(null);
    setIssues(live);
    if (live.length) return;
    setBusy(true);
    try {
      await api.patch(`/tournaments/${t.id}`, { committee: g, setupStep: 6 });
      toast("Committee settings saved.", "success");
      await reload();
    } catch (e) {
      if (e instanceof ApiFail && Array.isArray(e.data.issues)) setIssues((e.data.issues as unknown[]).map(String));
      else setError(errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  if (locked) {
    return (
      <div className="stack">
        <LockedBanner tournament={t} />
        <Card title="Rules committee">
          {t.status !== "draft" && <Alert kind="info" title="Locked after publication">These settings are shown publicly so everyone can see how decisions are made. They cannot be changed once the tournament is published.</Alert>}
          <dl className="kv">
            <dt>Members</dt>
            <dd>{gov.members.length === 0 ? "None" : <ul className="list-plain">{gov.members.map((m) => <li key={m.userId}>{m.name} - {roleText(m.role)}</li>)}</ul>}</dd>
            <dt>Quorum</dt><dd>{gov.quorum} vote(s) must be cast before a decision counts</dd>
            <dt>Approval needed</dt><dd>{THRESHOLDS.find((x) => x.value === gov.threshold)?.label}</dd>
            <dt>Chair casting vote</dt><dd>{gov.chairCastingVote ? "Yes, the chair breaks a tie" : "No"}</dd>
            <dt>Abstaining</dt><dd>{gov.allowAbstain ? "Allowed" : "Not allowed"}</dd>
            <dt>Involved members</dt><dd>{gov.recuseInvolved ? "Step aside from decisions they are involved in" : "May vote on their own cases"}</dd>
          </dl>
        </Card>
      </div>
    );
  }

  return (
    <div className="stack">
      <Alert kind="info" title="Who decides rule changes and disputed results?">
        <span className="text-small">The rules committee approves the rulebook and rules on special cases such as forfeits. Choose the members and how decisions are made. These settings are shown publicly and are locked when you publish.</span>
      </Alert>
      {(issues.length > 0 || (dirty && live.length > 0)) && (
        <Alert kind="warning" title="Needs attention">
          <ul className="issue-list">{(issues.length ? issues : live).map((m, i) => <li key={i}>{m}</li>)}</ul>
        </Alert>
      )}
      {error && <Alert kind="error" title="Could not save">{error}</Alert>}
      {usersError && <Alert kind="warning" title="Could not load the list of people">{usersError}</Alert>}

      <Card title="Members">
        {g.members.length === 0 && <p className="hint">No members yet. Add at least one voting member below.</p>}
        {g.members.map((m: CommitteeMember) => (
          <div className="member-row" key={m.userId}>
            <div><strong>{m.name}</strong><div className="hint">{ROLE_LABEL[users.find((u) => u.id === m.userId)?.role ?? "committee"]}</div></div>
            <SelectField label="Role on the committee" value={m.role} onChange={(v) => setRole(m.userId, v as MemberRole)} options={MEMBER_ROLES} />
            <button className="btn btn-secondary btn-sm" onClick={() => set("members", g.members.filter((x) => x.userId !== m.userId))} aria-label={`Remove ${m.name} from the committee`}><Icon name="x" />Remove</button>
          </div>
        ))}
        <div className="member-row">
          <SelectField label="Add a person" value={pick} onChange={setPick} placeholder="Choose a person" options={available.map((u) => ({ value: u.id, label: `${u.name} - ${ROLE_LABEL[u.role]}` }))} hint={available.length === 0 ? "Everyone with an account is already on the committee. Create more accounts on the People page." : "Anyone with an account can be added. Create accounts on the People page."} />
          <SelectField label="Role" value={pickRole} onChange={(v) => setPickRole(v as MemberRole)} options={MEMBER_ROLES} />
          <button className="btn btn-secondary" onClick={addMember} disabled={!pick}><Icon name="plus" />Add</button>
        </div>
      </Card>

      <Card title="How decisions are made">
        <div className="field-row">
          <TextField label="Quorum (minimum votes)" type="number" min={1} max={25} value={String(g.quorum)} onChange={(v) => set("quorum", Math.max(0, Math.floor(Number(v) || 0)))} hint={`How many members must vote before a decision counts. You have ${voters} voting member(s).`} />
          <SelectField label="Votes needed to approve" value={g.threshold} onChange={(v) => set("threshold", v as Governance["threshold"])} options={THRESHOLDS.map((x) => ({ value: x.value, label: x.label }))} hint={THRESHOLDS.find((x) => x.value === g.threshold)?.explain} />
        </div>
        <Check label="The chair has a casting vote" checked={g.chairCastingVote} onChange={(v) => set("chairCastingVote", v)} hint="If votes are tied, the chair's vote decides. Needs a chair." />
        <Check label="Members may abstain" checked={g.allowAbstain} onChange={(v) => set("allowAbstain", v)} hint="Abstaining counts towards the quorum but is not for or against." />
        <Check label="Members step aside from cases they are involved in" checked={g.recuseInvolved} onChange={(v) => set("recuseInvolved", v)} hint="For example a captain who is also on the committee cannot vote on a dispute about their own team." />
      </Card>

      <div className="cluster">
        <button className="btn btn-primary" onClick={save} disabled={busy || !dirty}>{busy ? "Saving..." : "Save committee settings"}</button>
        <span className="text-small muted" role="status">{dirty ? "You have unsaved changes." : "All changes saved."}</span>
      </div>
    </div>
  );
}
