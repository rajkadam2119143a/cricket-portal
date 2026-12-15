import { useMemo, useRef, useState } from "react";
import { Alert, Card, ConfirmDialog, Empty, Icon, SelectField, TextField, useToast } from "../ui";
import { ApiFail, api, errMsg } from "../../lib/api";
import type { Player, Team } from "../../lib/domain";
import type { DirectoryUser, PanelProps } from "../../lib/manageTypes";
import { currentRules, isLocked, LockedBanner, useReportDirty, useUsers } from "./shared";

/* Local editing model: a stable React key per row (new rows have no server id yet). */
type LPlayer = Player & { _k: string };
type LTeam = Omit<Team, "players"> & { _k: string; players: LPlayer[] };

let seq = 0;
const nk = () => `k${++seq}`;
const toLocal = (teams: Team[]): LTeam[] => teams.map((t) => ({ ...t, _k: nk(), players: t.players.map((p) => ({ ...p, _k: nk() })) }));
const autoCode = (name: string) => name.replace(/[^A-Za-z0-9]/g, "").slice(0, 3).toUpperCase();

function toPayload(teams: LTeam[]): Team[] {
  return teams.map((t) => {
    const { _k, players, contact, captainUserId, color, ...rest } = t;
    void _k;
    const c = contact ? { name: contact.name?.trim() || undefined, email: contact.email?.trim() || undefined, phone: contact.phone?.trim() || undefined } : undefined;
    return {
      ...rest,
      name: t.name.trim(),
      shortCode: t.shortCode.trim().toUpperCase(),
      ...(color?.trim() ? { color: color.trim() } : {}),
      ...(captainUserId ? { captainUserId } : {}),
      ...(c && (c.name || c.email || c.phone) ? { contact: c } : {}),
      players: players.map((p) => {
        const { _k: pk, ...pr } = p;
        void pk;
        return {
          ...pr,
          fullName: p.fullName.trim(),
          displayName: p.displayName.trim() || p.fullName.trim().slice(0, 40),
          jersey: p.jersey ?? null,
          battingStyle: p.battingStyle?.trim() || undefined,
          bowlingStyle: p.bowlingStyle?.trim() || undefined,
          externalId: p.externalId?.trim() || undefined,
        };
      }),
    };
  });
}

/** Mirrors the server's roster rules so most mistakes are caught before saving. */
function validateLocal(teams: LTeam[], squadMax: number): string[] {
  const out: string[] = [];
  const names = new Set<string>();
  const codes = new Set<string>();
  teams.forEach((t, i) => {
    const label = t.name.trim() || `Team ${i + 1}`;
    if (!t.name.trim()) out.push(`Team ${i + 1} needs a name.`);
    else if (names.has(t.name.trim().toLowerCase())) out.push(`Team name "${t.name.trim()}" is used twice. Give each team a different name.`);
    names.add(t.name.trim().toLowerCase());
    const code = t.shortCode.trim().toUpperCase();
    if (code.length < 2 || code.length > 5) out.push(`${label}: the short code must be 2 to 5 letters or numbers, for example LIO.`);
    else if (codes.has(code)) out.push(`Short code "${code}" is used twice. Give each team its own code.`);
    codes.add(code);
    const active = t.players.filter((p) => p.rosterStatus === "active").length;
    if (active > squadMax) out.push(`${label} has ${active} active players but the squad limit is ${squadMax}. Mark some as inactive or remove them.`);
    const seen = new Set<string>();
    const jerseys = new Set<number>();
    for (const p of t.players) {
      if (!p.fullName.trim()) {
        out.push(`${label}: a player has no name. Fill it in or remove the row.`);
        continue;
      }
      const key = p.externalId?.trim() ? `id:${p.externalId.trim().toLowerCase()}` : `n:${p.fullName.trim().toLowerCase()}`;
      if (seen.has(key)) out.push(`${label}: ${p.fullName.trim()} appears twice on the roster.`);
      seen.add(key);
      if (p.jersey !== null && p.jersey !== undefined) {
        if (!Number.isInteger(p.jersey) || p.jersey < 0 || p.jersey > 999) out.push(`${label}: jersey for ${p.fullName.trim()} must be a whole number from 0 to 999.`);
        else if (jerseys.has(p.jersey)) out.push(`${label}: jersey number ${p.jersey} is used twice.`);
        jerseys.add(p.jersey);
      }
    }
  });
  return out;
}

export default function TeamsStep(props: PanelProps & { onDirty?: (d: boolean) => void }) {
  // Remount (discard local state) whenever the server copy changes.
  return <TeamsEditor key={props.data.teamsVersion} {...props} />;
}

function TeamsEditor({ data, reload, onDirty }: PanelProps & { onDirty?: (d: boolean) => void }) {
  const t = data.tournament;
  const toast = useToast();
  const { users } = useUsers();
  const rules = currentRules(data);
  const locked = isLocked(t) || !data.canManage;
  const [teams, setTeams] = useState<LTeam[]>(() => toLocal(data.teams));
  const baseline = useRef(JSON.stringify(toPayload(toLocal(data.teams))));
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [issues, setIssues] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [removing, setRemoving] = useState<LTeam | null>(null);

  const dirty = useMemo(() => JSON.stringify(toPayload(teams)) !== baseline.current, [teams]);
  useReportDirty(dirty, onDirty);
  const captains = users.filter((u) => u.role === "captain");
  const hasFixtures = (id: string) => !!id && data.fixtures.some((f) => f.teamAId === id || f.teamBId === id);

  const updateTeam = (k: string, patch: Partial<LTeam>) => setTeams((all) => all.map((x) => (x._k === k ? { ...x, ...patch } : x)));
  const addTeam = () => {
    const team: LTeam = { _k: nk(), id: "", name: "", shortCode: "", status: "active", players: [] };
    setTeams((all) => [...all, team]);
    setOpenKey(team._k);
  };

  const save = async () => {
    setError(null);
    const local = validateLocal(teams, rules.squadMax);
    setIssues(local);
    if (local.length) return;
    setSaving(true);
    try {
      await api.put(`/tournaments/${t.id}/teams`, { teams: toPayload(teams), expectedVersion: data.teamsVersion });
      if (t.status === "draft") await api.patch(`/tournaments/${t.id}`, { setupStep: 4 }).catch(() => undefined);
      toast("Teams and players saved.", "success");
      await reload();
    } catch (e) {
      if (e instanceof ApiFail && e.code === "ROSTER_INVALID") {
        const list = Array.isArray(e.data.issues) ? (e.data.issues as unknown[]).map(String) : [e.message];
        setIssues(list);
      } else if (e instanceof ApiFail && e.code === "STALE_VERSION") {
        toast("Someone else changed the teams. The latest version has been loaded; please repeat your edits.", "error");
        await reload();
      } else setError(errMsg(e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="stack">
      <LockedBanner tournament={t} />
      <datalist id="batting-styles"><option value="Right-hand bat" /><option value="Left-hand bat" /></datalist>
      <datalist id="bowling-styles"><option value="Right-arm underarm" /><option value="Left-arm underarm" /><option value="Right-arm spin" /><option value="Left-arm spin" /></datalist>
      <Alert kind="info" title="Teams and players">
        <span className="text-small">You need at least two teams with two players each before you can publish. Squad limit: {rules.squadMax} players per team. Changes are saved when you press Save teams.</span>
      </Alert>

      {issues.length > 0 && (
        <Alert kind="error" title="Fix these before saving">
          <ul className="issue-list">{issues.map((m, i) => <li key={i}>{m}</li>)}</ul>
        </Alert>
      )}
      {error && <Alert kind="error" title="Could not save">{error}</Alert>}

      {teams.length === 0 ? (
        <Empty title="No teams yet" action={!locked ? <button className="btn btn-primary" onClick={addTeam}><Icon name="plus" />Add your first team</button> : undefined}>
          Add your first team, for example Lions (LIO). Then add the players, or import them from a spreadsheet.
        </Empty>
      ) : (
        teams.map((team) => (
          <TeamCard
            key={team._k}
            team={team}
            open={openKey === team._k}
            onToggle={() => setOpenKey(openKey === team._k ? null : team._k)}
            locked={locked}
            squadMax={rules.squadMax}
            captains={captains}
            tournamentId={t.id}
            dirty={dirty}
            hasFixtures={hasFixtures(team.id)}
            onChange={(patch) => updateTeam(team._k, patch)}
            onRemove={() => (team.id ? setRemoving(team) : setTeams((all) => all.filter((x) => x._k !== team._k)))}
            reload={reload}
          />
        ))
      )}

      {!locked && teams.length > 0 && (
        <div className="cluster">
          <button className="btn btn-secondary" onClick={addTeam}><Icon name="plus" />Add another team</button>
        </div>
      )}

      {!locked && (
        <div className="sticky-bar">
          <div className="cluster cluster--between">
            <span className="text-small muted" role="status">{dirty ? "You have unsaved changes." : "All changes saved."}</span>
            <div className="cluster">
              {dirty && <button className="btn btn-secondary" onClick={() => { setTeams(toLocal(data.teams)); setIssues([]); setError(null); }} disabled={saving}>Discard changes</button>}
              <button className="btn btn-primary" onClick={save} disabled={saving || !dirty}>{saving ? "Saving..." : "Save teams"}</button>
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={!!removing}
        title={`Remove ${removing?.name || "this team"}?`}
        confirmLabel="Remove team"
        destructive
        onCancel={() => setRemoving(null)}
        onConfirm={() => {
          if (removing) setTeams((all) => all.filter((x) => x._k !== removing._k));
          setRemoving(null);
        }}
      >
        The team and its {removing?.players.length ?? 0} player(s) will be removed when you press Save teams. This cannot be undone after saving.
      </ConfirmDialog>
    </div>
  );
}

/* ------------------------------------------------------------------------ one team */
function TeamCard({ team, open, onToggle, locked, squadMax, captains, tournamentId, dirty, hasFixtures, onChange, onRemove, reload }: {
  team: LTeam;
  open: boolean;
  onToggle: () => void;
  locked: boolean;
  squadMax: number;
  captains: DirectoryUser[];
  tournamentId: string;
  dirty: boolean;
  hasFixtures: boolean;
  onChange: (p: Partial<LTeam>) => void;
  onRemove: () => void;
  reload: () => Promise<void>;
}) {
  const active = team.players.filter((p) => p.rosterStatus === "active").length;
  const over = active > squadMax;
  const withdrawn = team.status === "withdrawn";
  const panelId = `team-${team._k}`;
  const setName = (name: string) => onChange({ name, shortCode: !team.shortCode || team.shortCode === autoCode(team.name) ? autoCode(name) : team.shortCode });
  const updatePlayer = (k: string, patch: Partial<LPlayer>) => onChange({ players: team.players.map((p) => (p._k === k ? { ...p, ...patch } : p)) });
  const addPlayer = () => onChange({ players: [...team.players, { _k: nk(), id: "", fullName: "", displayName: "", jersey: null, rosterStatus: "active" }] });
  const captainOptions = captains.map((u) => ({ value: u.id, label: `${u.name} (${u.email})` }));
  if (team.captainUserId && !captainOptions.some((o) => o.value === team.captainUserId)) captainOptions.unshift({ value: team.captainUserId, label: "Current captain (account not in the list)" });

  return (
    <Card flat={false}>
      <div className="team-head">
        <div>
          <div className="team-head__title">
            {team.color && <span className="badge-swatch" style={{ background: team.color }} aria-hidden="true" />}
            {team.name || "New team"} {team.shortCode && <span className="muted">({team.shortCode.toUpperCase()})</span>}
          </div>
          <div className="cluster text-small">
            <span className={`tag ${withdrawn ? "tag--done" : "tag--ok"}`}><Icon name={withdrawn ? "x" : "check"} />{withdrawn ? "Withdrawn" : "Active"}</span>
            <span className={over ? "" : "muted"}>{active} active of {squadMax} players max{over ? " - too many" : ""}</span>
            {!team.id && <span className="tag tag--warn"><Icon name="clock" />Not saved yet</span>}
          </div>
        </div>
        <button className="btn btn-secondary btn-sm" aria-expanded={open} aria-controls={panelId} onClick={onToggle}>{open ? "Close" : locked ? "View" : "Edit team and players"}</button>
      </div>

      {open && (
        <div id={panelId} style={{ marginTop: "var(--space-md)" }}>
          <fieldset disabled={locked}>
            <legend>Team</legend>
            <div className="field-row" style={{ "--cols": 3 } as React.CSSProperties}>
              <TextField label="Team name" value={team.name} onChange={setName} maxLength={60} hint="For example Lions." required />
              <TextField label="Short code" value={team.shortCode} onChange={(v) => onChange({ shortCode: v.toUpperCase() })} maxLength={5} hint="2 to 5 letters, for example LIO." required />
              <TextField label="Team colour (optional)" value={team.color ?? ""} onChange={(v) => onChange({ color: v })} maxLength={20} hint="A colour name or code. Shown as a small swatch." />
            </div>
            <div className="field-row">
              <SelectField label="Captain's account (optional)" value={team.captainUserId ?? ""} onChange={(v) => onChange({ captainUserId: v || undefined })} options={captainOptions} placeholder="No captain linked yet" hint="Captains sign in to see their fixtures. Add captains on the People page." />
              <SelectField label="Team status" value={team.status} onChange={(v) => onChange({ status: v === "withdrawn" ? "withdrawn" : "active" })} options={[{ value: "active", label: "Active - plays in the tournament" }, { value: "withdrawn", label: "Withdrawn - no new fixtures" }]} />
            </div>
            <details className="how">
              <summary>Private contact for the team</summary>
              <p className="text-small private-note"><Icon name="lock" />Private, never shown publicly. Only organizers can see it.</p>
              <div className="field-row" style={{ "--cols": 3 } as React.CSSProperties}>
                <TextField label="Contact name" value={team.contact?.name ?? ""} onChange={(v) => onChange({ contact: { ...team.contact, name: v } })} maxLength={80} />
                <TextField label="Contact email" type="email" value={team.contact?.email ?? ""} onChange={(v) => onChange({ contact: { ...team.contact, email: v } })} maxLength={120} />
                <TextField label="Contact phone" type="tel" value={team.contact?.phone ?? ""} onChange={(v) => onChange({ contact: { ...team.contact, phone: v } })} maxLength={30} />
              </div>
            </details>
          </fieldset>

          <div className="cluster cluster--between" style={{ marginBottom: "var(--space-sm)" }}>
            <h4 style={{ margin: 0 }}>Players ({team.players.length})</h4>
            {!locked && <button className="btn btn-secondary btn-sm" onClick={addPlayer}><Icon name="plus" />Add player</button>}
          </div>
          {team.players.length === 0 && <p className="hint">No players yet. Add them one by one, or import a spreadsheet below.</p>}
          {team.players.map((p) => (
            <PlayerRow key={p._k} p={p} locked={locked} onChange={(patch) => updatePlayer(p._k, patch)} onRemove={() => onChange({ players: team.players.filter((x) => x._k !== p._k) })} />
          ))}

          {!locked && (
            <RosterCsv tournamentId={tournamentId} team={team} blocked={dirty || !team.id} squadMax={squadMax} reload={reload} />
          )}

          {!locked && (
            <div className="cluster" style={{ marginTop: "var(--space-md)" }}>
              {withdrawn ? (
                <button className="btn btn-secondary btn-sm" onClick={() => onChange({ status: "active" })}>Reinstate team</button>
              ) : hasFixtures ? (
                <button className="btn btn-secondary btn-sm" onClick={() => onChange({ status: "withdrawn" })}>Withdraw team</button>
              ) : null}
              {hasFixtures ? (
                <span className="hint">This team has fixtures, so it cannot be deleted. Withdraw it instead.</span>
              ) : (
                <button className="btn btn-destructive btn-sm" onClick={onRemove}>Delete team</button>
              )}
            </div>
          )}
        </div>
      )}
    </Card>
  );
}

function PlayerRow({ p, locked, onChange, onRemove }: { p: LPlayer; locked: boolean; onChange: (patch: Partial<LPlayer>) => void; onRemove: () => void }) {
  return (
    <div className={`player-row${p.rosterStatus === "inactive" ? " player-row--inactive" : ""}`}>
      <fieldset disabled={locked} style={{ border: 0, padding: 0, margin: 0, background: "transparent" }}>
        <div className="field-row" style={{ "--cols": 3 } as React.CSSProperties}>
          <TextField label="Full name" value={p.fullName} onChange={(v) => onChange({ fullName: v })} maxLength={80} required />
          <TextField label="Name on scorecards" value={p.displayName} onChange={(v) => onChange({ displayName: v })} maxLength={40} hint="Optional. Defaults to the full name." />
          <TextField label="Jersey number" type="number" min={0} max={999} inputMode="numeric" value={p.jersey === null || p.jersey === undefined ? "" : String(p.jersey)} onChange={(v) => onChange({ jersey: v === "" ? null : Number(v) })} />
        </div>
        <div className="field-row" style={{ "--cols": 3 } as React.CSSProperties}>
          <Free label="Batting style" value={p.battingStyle ?? ""} list="batting-styles" onChange={(v) => onChange({ battingStyle: v })} />
          <Free label="Bowling style" value={p.bowlingStyle ?? ""} list="bowling-styles" onChange={(v) => onChange({ bowlingStyle: v })} />
          <SelectField label="Roster status" value={p.rosterStatus} onChange={(v) => onChange({ rosterStatus: v === "inactive" ? "inactive" : "active" })} options={[{ value: "active", label: "Active - in the squad" }, { value: "inactive", label: "Inactive - not available" }]} />
        </div>
        <details>
          <summary className="text-small">Advanced: external ID</summary>
          <TextField label="External ID (optional)" value={p.externalId ?? ""} onChange={(v) => onChange({ externalId: v })} maxLength={40} hint="An ID from another system, used to spot duplicate players." />
        </details>
      </fieldset>
      {!locked && <button className="btn btn-secondary btn-sm" onClick={onRemove} aria-label={`Remove player ${p.fullName || "(unnamed)"}`}><Icon name="x" />Remove player</button>}
    </div>
  );
}

function Free({ label, value, onChange, list }: { label: string; value: string; onChange: (v: string) => void; list: string }) {
  return (
    <TextField label={label} value={value} onChange={onChange} maxLength={40} list={list} />
  );
}

/* ------------------------------------------------------------------------ CSV roster import */
interface ImportReport { imported: number; valid: number; errors: { row: number; message: string }[]; applied: boolean }

function RosterCsv({ tournamentId, team, blocked, squadMax, reload }: { tournamentId: string; team: LTeam; blocked: boolean; squadMax: number; reload: () => Promise<void> }) {
  const toast = useToast();
  const [csv, setCsv] = useState("");
  const [skip, setSkip] = useState(false);
  const [report, setReport] = useState<ImportReport | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async (dryRun: boolean) => {
    setBusy(true);
    setError(null);
    try {
      const r = await api.post<ImportReport>(`/tournaments/${tournamentId}/teams/import`, { teamId: team.id, csv, dryRun, skipInvalid: skip });
      setReport(r);
      if (!dryRun) {
        if (r.applied) {
          toast(`${r.imported} player(s) imported into ${team.name}.`, "success");
          await reload();
        } else toast("Nothing was imported. Fix the rows listed below.", "error");
      }
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  const hasGeneral = !!report?.errors.some((e) => e.row === 0);
  const canApply = !!report && report.valid > 0 && !hasGeneral && (report.errors.length === 0 || skip);

  return (
    <details className="how" style={{ marginTop: "var(--space-md)" }}>
      <summary>Import or export players (spreadsheet / CSV)</summary>
      {blocked ? (
        <Alert kind="info">Save your changes first. Importing needs the team to be saved so the players can be added to it.</Alert>
      ) : (
        <div className="stack">
          <p className="text-small">
            Use a CSV file with a header row. Required column: <code>fullName</code>. Optional: displayName, jersey, battingStyle, bowlingStyle, externalId. Squad limit: {squadMax}.{" "}
            <a href={`/api/tournaments/${tournamentId}/teams/${team.id}/roster.csv`} download><Icon name="download" /> Download this roster as CSV</a>
          </p>
          <div className="field">
            <label htmlFor={`csvfile-${team._k}`}>Choose a CSV file</label>
            <input id={`csvfile-${team._k}`} type="file" accept=".csv,text/csv" onChange={async (e) => { const f = e.target.files?.[0]; if (f) { setCsv(await f.text()); setReport(null); } }} />
          </div>
          <div className="field">
            <label htmlFor={`csvtext-${team._k}`}>Or paste the rows here</label>
            <textarea id={`csvtext-${team._k}`} className="csv-box" value={csv} onChange={(e) => { setCsv(e.target.value); setReport(null); }} placeholder={"fullName,jersey\nAsha Rao,7\nBen Carter,11"} />
          </div>
          <label className="check"><input type="checkbox" checked={skip} onChange={(e) => setSkip(e.target.checked)} /><span>Skip rows with problems and import the rest</span></label>
          {error && <Alert kind="error">{error}</Alert>}
          <div className="cluster">
            <button className="btn btn-secondary" onClick={() => run(true)} disabled={busy || !csv.trim()}>{busy ? "Checking..." : "Check file"}</button>
            <button className="btn btn-primary" onClick={() => run(false)} disabled={busy || !canApply}>Import {report?.valid ?? 0} player(s)</button>
          </div>
          {report && (
            <div role="status">
              <Alert kind={report.errors.length ? "warning" : "success"} title={`${report.valid} row(s) are valid${report.errors.length ? `, ${report.errors.length} problem(s) found` : ""}`}>
                {report.errors.length === 0 ? <span className="text-small">Everything looks good. Press Import to add the players.</span> : (
                  <>
                    <span className="text-small">Nothing is dropped silently. {skip ? "Rows with problems will be skipped." : "Fix the rows below, or tick the skip option above."}</span>
                    <ul className="issue-list csv-errors">
                      {report.errors.map((er, i) => <li key={i}>{er.row ? `Row ${er.row}: ` : ""}{er.message}</li>)}
                    </ul>
                    {hasGeneral && <span className="text-small">A team-wide problem (such as the squad limit) must be fixed before importing.</span>}
                  </>
                )}
              </Alert>
            </div>
          )}
        </div>
      )}
    </details>
  );
}
