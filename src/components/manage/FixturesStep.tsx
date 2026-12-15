import { useMemo, useState } from "react";
import { Alert, Card, ConfirmDialog, Dialog, Empty, Icon, SelectField, StatusTag, TextField, Check, useToast } from "../ui";
import { api, errMsg } from "../../lib/api";
import type { Fixture } from "../../lib/domain";
import { fmtDateTime, fromLocalInput, STAGE_TEXT, teamIndex, toLocalInput } from "../../lib/format";
import type { PanelProps } from "../../lib/manageTypes";
import { currentRules, isLocked, LockedBanner, useUsers } from "./shared";

const STAGES = Object.entries(STAGE_TEXT).map(([value, label]) => ({ value, label }));
const UNSTARTED: Fixture["status"][] = ["scheduled", "postponed", "cancelled"];
const STARTED: Fixture["status"][] = ["toss_pending", "live", "innings_break", "completed", "result_pending", "abandoned"];

const browserTz = () => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone;
  } catch {
    return "";
  }
};

export default function FixturesStep({ data, reload }: PanelProps) {
  const t = data.tournament;
  const toast = useToast();
  const { users } = useUsers();
  const rules = currentRules(data);
  const locked = isLocked(t) || !data.canManage;
  const tidx = useMemo(() => teamIndex(data.teams), [data.teams]);
  const activeTeams = data.teams.filter((x) => x.status === "active");
  const scorekeepers = users.filter((u) => u.role === "scorekeeper");
  const fixtures = useMemo(() => [...data.fixtures].sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt)), [data.fixtures]);
  const [editing, setEditing] = useState<Fixture | "new" | null>(null);
  const [deleting, setDeleting] = useState<Fixture | null>(null);
  const [busy, setBusy] = useState(false);
  const tzDiffers = browserTz() && browserTz() !== t.timezone;

  const name = (id: string) => tidx[id]?.name ?? "Unknown team";

  const remove = async () => {
    if (!deleting) return;
    setBusy(true);
    try {
      await api.del(`/tournaments/${t.id}/fixtures/${deleting.id}`);
      toast("Fixture deleted.", "success");
      setDeleting(null);
      await reload();
    } catch (e) {
      toast(errMsg(e), "error");
      setDeleting(null);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="stack">
      <LockedBanner tournament={t} />
      {activeTeams.length < 2 && !locked && <Alert kind="warning" title="Add at least two active teams first">Fixtures pair up teams, so go back to the Teams step and add your teams, for example Lions (LIO) and Tigers (TIG).</Alert>}

      {!locked && activeTeams.length >= 2 && (
        <GeneratePanel data={data} reload={reload} tzDiffers={!!tzDiffers} />
      )}

      <Card
        title={`Fixtures (${fixtures.length})`}
        actions={!locked && activeTeams.length >= 2 ? <button className="btn btn-secondary btn-sm" onClick={() => setEditing("new")}><Icon name="plus" />Add a fixture</button> : undefined}
      >
        {fixtures.length === 0 ? (
          <Empty title="No fixtures yet">Generate a round-robin above, where every team plays every other team, or add matches one at a time. Knockout matches such as semi-finals can be added once the league is done.</Empty>
        ) : (
          <div className="table-wrap">
            <table className="stackable">
              <thead>
                <tr><th>Date and time</th><th>Match</th><th>Stage</th><th>Venue</th><th>Scorekeeper</th><th>Status</th><th><span className="sr-only">Actions</span></th></tr>
              </thead>
              <tbody>
                {fixtures.map((f) => (
                  <tr key={f.id}>
                    <td data-label="When" className="cell-title nowrap">{fmtDateTime(f.scheduledAt, t.timezone)}</td>
                    <td data-label="Match">{name(f.teamAId)} v {name(f.teamBId)}</td>
                    <td data-label="Stage">{STAGE_TEXT[f.stage] ?? f.stage}{f.group ? `, group ${f.group}` : ""}{f.round ? `, ${f.round}` : ""}</td>
                    <td data-label="Venue">{f.venue || "-"}</td>
                    <td data-label="Scorekeeper">{f.scorekeeperName ?? <span className="muted">Not assigned</span>}</td>
                    <td data-label="Status"><StatusTag status={f.status} /></td>
                    <td data-label="Actions">
                      {!locked && (
                        <span className="row-actions">
                          <button className="btn btn-secondary btn-sm" onClick={() => setEditing(f)} aria-label={`Edit ${name(f.teamAId)} v ${name(f.teamBId)}`}>Edit</button>
                          {UNSTARTED.includes(f.status) && <button className="btn btn-destructive btn-sm" onClick={() => setDeleting(f)} aria-label={`Delete ${name(f.teamAId)} v ${name(f.teamBId)}`}>Delete</button>}
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="hint">Times are shown in the tournament time zone ({t.timezone}).</p>
      </Card>

      {editing && (
        <FixtureDialog
          key={editing === "new" ? "new" : editing.id}
          fixture={editing === "new" ? null : editing}
          data={data}
          overs={rules.oversPerInnings}
          scorekeepers={scorekeepers.map((u) => ({ value: u.id, label: `${u.name} (${u.email})` }))}
          tzDiffers={!!tzDiffers}
          onClose={() => setEditing(null)}
          onDone={async () => {
            setEditing(null);
            await reload();
          }}
        />
      )}

      <ConfirmDialog open={!!deleting} title="Delete this fixture?" confirmLabel="Delete fixture" destructive busy={busy} onCancel={() => setDeleting(null)} onConfirm={remove}>
        {deleting ? `${name(deleting.teamAId)} v ${name(deleting.teamBId)} on ${fmtDateTime(deleting.scheduledAt, t.timezone)} will be removed. Only fixtures that have not started can be deleted.` : null}
      </ConfirmDialog>
    </div>
  );
}

/* ------------------------------------------------------------------ round-robin generator */
function GeneratePanel({ data, reload, tzDiffers }: PanelProps & { tzDiffers: boolean }) {
  const t = data.tournament;
  const toast = useToast();
  const n = data.teams.filter((x) => x.status === "active").length;
  const [startAt, setStartAt] = useState("");
  const [interval, setIntervalMin] = useState("120");
  const [perDay, setPerDay] = useState("2");
  const [venue, setVenue] = useState(t.venues[0] ?? "");
  const [double, setDouble] = useState(false);
  const [stage, setStage] = useState<"league" | "group">("league");
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const count = (n * (n - 1)) / 2 * (double ? 2 : 1);

  const problem = !startAt ? "Choose when the first match starts." : Number(interval) < 15 || Number(interval) > 1440 || !Number.isInteger(Number(interval)) ? "Time between matches must be 15 to 1440 minutes." : Number(perDay) < 1 || Number(perDay) > 12 || !Number.isInteger(Number(perDay)) ? "Matches per day must be between 1 and 12." : null;

  const run = async () => {
    setBusy(true);
    setError(null);
    try {
      await api.post(`/tournaments/${t.id}/fixtures/generate`, { startAt: fromLocalInput(startAt), intervalMinutes: Number(interval), venue, doubleRound: double, matchesPerDay: Number(perDay), stage });
      if (t.status === "draft") await api.patch(`/tournaments/${t.id}`, { setupStep: 5 }).catch(() => undefined);
      toast(`${count} fixtures created.`, "success");
      setConfirm(false);
      await reload();
    } catch (e) {
      setError(errMsg(e));
      setConfirm(false);
    } finally {
      setBusy(false);
    }
  };

  const go = () => {
    if (problem) return setError(problem);
    setError(null);
    if (data.fixtures.length > 0) setConfirm(true);
    else void run();
  };

  return (
    <details className="how" open={data.fixtures.length === 0}>
      <summary>Quick start: generate a round-robin (every team plays every other team)</summary>
      <div className="stack">
        {error && <Alert kind="error" title="Could not generate fixtures">{error}</Alert>}
        <div className="field-row">
          <TextField label="First match starts" type="datetime-local" value={startAt} onChange={setStartAt} hint={tzDiffers ? `Entered in your device's time zone (${browserTz()}); shown to everyone in ${t.timezone}.` : `Time zone: ${t.timezone}.`} required />
          <TextField label="Minutes between matches on the same day" type="number" min={15} max={1440} value={interval} onChange={setIntervalMin} />
        </div>
        <div className="field-row">
          <TextField label="Matches per day" type="number" min={1} max={12} value={perDay} onChange={setPerDay} hint="Extra matches roll over to the next day." />
          <Field2 venues={t.venues} venue={venue} setVenue={setVenue} />
        </div>
        <div className="field-row">
          <SelectField label="Stage" value={stage} onChange={(v) => setStage(v === "group" ? "group" : "league")} options={[{ value: "league", label: "League" }, { value: "group", label: "Group stage" }]} />
          <Check label="Everyone plays everyone twice (home and away)" checked={double} onChange={setDouble} />
        </div>
        <p className="text-small">With {n} active team(s) this will create <strong>{count}</strong> fixture(s). You can edit times, venues and scorekeepers afterwards.</p>
        <button className="btn btn-primary" onClick={go} disabled={busy || n < 2}>{busy ? "Generating..." : `Generate ${count} fixtures`}</button>
      </div>
      <ConfirmDialog open={confirm} title="Add more fixtures?" confirmLabel={`Add ${count} fixtures`} busy={busy} onCancel={() => setConfirm(false)} onConfirm={run}>
        You already have {data.fixtures.length} fixture(s). This adds {count} more and does not replace them, so you may end up with duplicate pairings.
      </ConfirmDialog>
    </details>
  );
}

function Field2({ venues, venue, setVenue }: { venues: string[]; venue: string; setVenue: (v: string) => void }) {
  return venues.length > 0 ? (
    <SelectField label="Venue" value={venue} onChange={setVenue} options={venues.map((v) => ({ value: v, label: v }))} placeholder="No fixed venue" />
  ) : (
    <TextField label="Venue (optional)" value={venue} onChange={setVenue} maxLength={80} hint="Add venues in the Tournament step to pick from a list." />
  );
}

/* ------------------------------------------------------------------ add / edit one fixture */
function FixtureDialog({ fixture, data, overs, scorekeepers, tzDiffers, onClose, onDone }: { fixture: Fixture | null; data: PanelProps["data"]; overs: number; scorekeepers: { value: string; label: string }[]; tzDiffers: boolean; onClose: () => void; onDone: () => Promise<void> }) {
  const t = data.tournament;
  const toast = useToast();
  const isNew = !fixture;
  const started = !!fixture && STARTED.includes(fixture.status);
  const teams = data.teams.filter((x) => x.status === "active");
  const [teamA, setTeamA] = useState(fixture?.teamAId ?? "");
  const [teamB, setTeamB] = useState(fixture?.teamBId ?? "");
  const [when, setWhen] = useState(fixture ? toLocalInput(fixture.scheduledAt) : "");
  const [venue, setVenue] = useState(fixture?.venue ?? t.venues[0] ?? "");
  const [stage, setStage] = useState<string>(fixture?.stage ?? "league");
  const [group, setGroup] = useState(fixture?.group ?? "");
  const [round, setRound] = useState(fixture?.round ?? "");
  const [ov, setOv] = useState(String(fixture?.overs ?? overs));
  const [sk, setSk] = useState(fixture?.scorekeeperId ?? "");
  const [status, setStatus] = useState<string>(fixture && UNSTARTED.includes(fixture.status) ? fixture.status : "scheduled");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const skOptions = [...scorekeepers];
  if (sk && !skOptions.some((o) => o.value === sk)) skOptions.unshift({ value: sk, label: fixture?.scorekeeperName ?? "Current scorekeeper" });
  const teamOpts = teams.map((x) => ({ value: x.id, label: `${x.name} (${x.shortCode})` }));
  if (fixture) for (const id of [fixture.teamAId, fixture.teamBId]) if (!teamOpts.some((o) => o.value === id)) { const tm = data.teams.find((x) => x.id === id); teamOpts.push({ value: id, label: tm ? `${tm.name} (withdrawn)` : id }); }

  const save = async () => {
    setError(null);
    if (isNew && (!teamA || !teamB)) return setError("Choose both teams.");
    if (isNew && teamA === teamB) return setError("A team cannot play itself. Choose two different teams.");
    if (!when) return setError("Choose the date and time of the match.");
    const o = Number(ov);
    if (!Number.isInteger(o) || o < 1 || o > 50) return setError("Overs per innings must be a whole number from 1 to 50.");
    setBusy(true);
    try {
      if (isNew) {
        await api.post(`/tournaments/${t.id}/fixtures`, { fixtures: [{ teamAId: teamA, teamBId: teamB, scheduledAt: fromLocalInput(when), venue, stage, ...(group.trim() ? { group: group.trim() } : {}), ...(round.trim() ? { round: round.trim() } : {}), overs: o, ...(sk ? { scorekeeperId: sk } : {}) }] });
        if (t.status === "draft") await api.patch(`/tournaments/${t.id}`, { setupStep: 5 }).catch(() => undefined);
        toast("Fixture added.", "success");
      } else {
        const body: Record<string, unknown> = { scheduledAt: fromLocalInput(when), venue, round: round.trim(), group: group.trim(), scorekeeperId: sk || null };
        if (!started) Object.assign(body, { overs: o, stage, status });
        await api.patch(`/tournaments/${t.id}/fixtures/${fixture.id}`, body);
        toast("Fixture updated.", "success");
      }
      await onDone();
    } catch (e) {
      setError(errMsg(e));
      setBusy(false);
    }
  };

  const venueField = t.venues.length > 0 ? (
    <SelectField label="Venue" value={venue} onChange={setVenue} options={[...(venue && !t.venues.includes(venue) ? [{ value: venue, label: venue }] : []), ...t.venues.map((v) => ({ value: v, label: v }))]} placeholder="No fixed venue" />
  ) : (
    <TextField label="Venue (optional)" value={venue} onChange={setVenue} maxLength={80} />
  );

  return (
    <Dialog
      open
      title={isNew ? "Add a fixture" : "Edit fixture"}
      onClose={onClose}
      actions={
        <>
          <button className="btn btn-secondary" onClick={onClose} disabled={busy}>Cancel</button>
          <button className="btn btn-primary" onClick={save} disabled={busy}>{busy ? "Saving..." : isNew ? "Add fixture" : "Save changes"}</button>
        </>
      }
    >
      <div className="stack">
        {error && <Alert kind="error">{error}</Alert>}
        {started && <Alert kind="info">This match has started. You can still change the time, venue and scorekeeper, but not its format or status.</Alert>}
        {isNew ? (
          <div className="field-row">
            <SelectField label="Team A" value={teamA} onChange={setTeamA} options={teamOpts} placeholder="Choose a team" />
            <SelectField label="Team B" value={teamB} onChange={setTeamB} options={teamOpts} placeholder="Choose a team" />
          </div>
        ) : (
          <div>
            <strong>{teamOpts.find((o) => o.value === teamA)?.label} v {teamOpts.find((o) => o.value === teamB)?.label}</strong>
            <div className="hint">Teams cannot be changed. Delete the fixture and add it again if you chose the wrong teams.</div>
          </div>
        )}
        <TextField label="Date and time" type="datetime-local" value={when} onChange={setWhen} required hint={tzDiffers ? `Entered in your device's time zone (${browserTz()}); shown in ${t.timezone}.` : `Time zone: ${t.timezone}.`} />
        {venueField}
        <div className="field-row">
          <SelectField label="Stage" value={stage} onChange={setStage} options={STAGES} hint="Use Semi-final, Third place or Final for knockout matches." />
          <TextField label="Overs per innings" type="number" min={1} max={50} value={ov} onChange={setOv} hint={`The rulebook default is ${overs}.`} />
        </div>
        <div className="field-row">
          <TextField label="Round (optional)" value={round} onChange={setRound} maxLength={40} hint="For example Round 1." />
          {stage === "group" && <TextField label="Group" value={group} onChange={setGroup} maxLength={20} hint="For example A." />}
        </div>
        <SelectField label="Scorekeeper" value={sk} onChange={setSk} options={skOptions} placeholder="Not assigned yet" hint={skOptions.length === 0 ? "No scorekeeper accounts yet. Add them on the People page." : "The person who will score this match ball by ball."} />
        {!isNew && !started && (
          <SelectField label="Status" value={status} onChange={setStatus} options={[{ value: "scheduled", label: "Scheduled" }, { value: "postponed", label: "Postponed" }, { value: "cancelled", label: "Cancelled" }]} hint={status === "cancelled" ? "A cancelled match will not be played and will not count in the standings." : undefined} />
        )}
      </div>
    </Dialog>
  );
}
