import { useMemo, useState } from "react";
import { ApiFail, api, errMsg } from "../../lib/api";
import type { Player, Team } from "../../lib/domain";
import { Alert, Card, SaveState, TextField } from "../ui";
import { ChoiceGroup, plural, type ManageData } from "./shared";

const pname = (p: Player) => `${p.displayName || p.fullName}${p.jersey ? ` (#${p.jersey})` : ""}`;

/** Toss and playing XI. Only used before the first ball. */
export function SetupPanel({ data, onSaved }: { data: ManageData; onSaved: () => Promise<void> }) {
  const { match, rules, permissions } = data;
  const teams = useMemo(() => [match.teamAId, match.teamBId].map((id) => data.teams.find((t) => t.id === id)).filter((t): t is Team => !!t), [match.teamAId, match.teamBId, data.teams]);
  const [winner, setWinner] = useState(match.toss?.winnerTeamId ?? "");
  const [decision, setDecision] = useState<string>(match.toss?.decision ?? "");
  const [xi, setXi] = useState<Record<string, string[]>>(() => ({ [match.teamAId]: match.xi[match.teamAId] ?? [], [match.teamBId]: match.xi[match.teamBId] ?? [] }));
  const [umpires, setUmpires] = useState(match.officials.umpires ?? "");
  const [showOthers, setShowOthers] = useState(false);
  const [reason, setReason] = useState("");
  const [save, setSave] = useState<"idle" | "pending" | "saved" | "error">("idle");
  const [err, setErr] = useState<string | null>(null);

  const max = rules.playingXI;
  const activeIds = new Set(teams.flatMap((t) => t.players.filter((p) => p.rosterStatus === "active").map((p) => p.id)));
  const offRoster = teams.flatMap((t) => (xi[t.id] ?? []).filter((id) => !activeIds.has(id)));
  const allPlayers = Object.fromEntries(teams.flatMap((t) => t.players).map((p) => [p.id, p]));

  const toggle = (teamId: string, id: string, on: boolean) => {
    setSave("idle");
    setXi((cur) => {
      const list = cur[teamId] ?? [];
      return { ...cur, [teamId]: on ? (list.includes(id) ? list : [...list, id]) : list.filter((x) => x !== id) };
    });
  };

  const problems: string[] = [];
  if (!winner) problems.push("Choose who won the toss.");
  if (!decision) problems.push("Choose whether the toss winner bats or bowls first.");
  for (const t of teams) {
    const n = (xi[t.id] ?? []).length;
    if (n < 2) problems.push(`Select at least 2 players for ${t.name}.`);
    if (n > max) problems.push(`${t.name} has more than ${max} players selected.`);
  }
  if (offRoster.length && reason.trim().length < 3) problems.push("Give a reason for selecting players who are not on the active roster.");

  const winnerTeam = teams.find((t) => t.id === winner);
  const other = teams.find((t) => t.id !== winner);
  const battingFirst = winnerTeam && decision ? (decision === "bat" ? winnerTeam : other) : null;

  async function submit() {
    setSave("pending");
    setErr(null);
    try {
      await api.put(`/matches/${match.id}/setup`, {
        toss: { winnerTeamId: winner, decision },
        xi,
        umpires: umpires.trim() || undefined,
        ...(offRoster.length ? { overrideReason: reason.trim() } : {}),
      });
      setSave("saved");
      await onSaved();
    } catch (e) {
      setSave("error");
      if (e instanceof ApiFail && e.code === "NOT_IN_ROSTER") {
        const ids = Array.isArray(e.data.playerIds) ? (e.data.playerIds as string[]) : [];
        setErr(`${e.message}${ids.length ? ` Not on the active roster: ${ids.map((i) => (allPlayers[i] ? pname(allPlayers[i]) : "unknown player")).join(", ")}.` : ""}`);
      } else setErr(errMsg(e));
    }
  }

  return (
    <div className="stack">
      <Card title="1. Toss">
        <div className="stack">
          <ChoiceGroup legend="Who won the toss?" value={winner} onChange={(v) => { setWinner(v); setSave("idle"); }} items={teams.map((t) => ({ value: t.id, label: t.name }))} />
          <ChoiceGroup legend="The toss winner chose to" value={decision} onChange={(v) => { setDecision(v); setSave("idle"); }} items={[{ value: "bat", label: "Bat first" }, { value: "bowl", label: "Bowl first" }]} />
          {battingFirst && <p className="hint" style={{ margin: 0 }}>{battingFirst.name} will bat first.</p>}
        </div>
      </Card>

      {teams.map((t) => {
        const picked = xi[t.id] ?? [];
        const full = picked.length >= max;
        const active = t.players.filter((p) => p.rosterStatus === "active");
        const inactive = t.players.filter((p) => p.rosterStatus !== "active" || picked.includes(p.id)).filter((p) => !active.includes(p));
        return (
          <Card key={t.id} title={`2. Playing XI - ${t.name}`}>
            <p className={`text-small${picked.length > max || picked.length < 2 ? "" : " muted"}`} role="status" style={{ marginTop: 0 }}>
              <b>{picked.length}</b> of {max} selected (at least 2, at most {max}).
              {full && " The XI is full - untick a player to choose someone else."}
            </p>
            {active.length === 0 && <Alert kind="warning">This team has no active players on its roster.</Alert>}
            <fieldset className="choice-set">
              <legend className="sr-only">Players for {t.name}</legend>
              <div className="xi-list">
                {active.map((p) => {
                  const on = picked.includes(p.id);
                  return (
                    <label key={p.id} className="check xi-row">
                      <input type="checkbox" checked={on} disabled={!on && full} onChange={(e) => toggle(t.id, p.id, e.target.checked)} />
                      <span>{pname(p)}</span>
                    </label>
                  );
                })}
              </div>
            </fieldset>
            {permissions.isOrganizer && (inactive.length > 0 || showOthers) && (
              <div className="stack-sm">
                <label className="check xi-row">
                  <input type="checkbox" checked={showOthers} onChange={(e) => setShowOthers(e.target.checked)} />
                  <span>Organizer override: show players who are not on the active roster</span>
                </label>
                {(showOthers || inactive.some((p) => picked.includes(p.id))) && (
                  <div className="xi-list">
                    {inactive.map((p) => {
                      const on = picked.includes(p.id);
                      return (
                        <label key={p.id} className="check xi-row">
                          <input type="checkbox" checked={on} disabled={!on && full} onChange={(e) => toggle(t.id, p.id, e.target.checked)} />
                          <span>{pname(p)} <span className="tag">Not on the active roster</span></span>
                        </label>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </Card>
        );
      })}

      {offRoster.length > 0 && (
        <Card title="Roster override">
          <Alert kind="warning">{plural(offRoster.length, "selected player")} not on an active roster. This is recorded in the audit log.</Alert>
          <TextField label="Reason for the override" value={reason} onChange={(v) => { setReason(v); setSave("idle"); }} maxLength={300} />
        </Card>
      )}

      <Card title="3. Officials (optional)">
        <TextField label="Umpires" value={umpires} onChange={(v) => { setUmpires(v); setSave("idle"); }} maxLength={200} />
      </Card>

      {err && <Alert kind="error" title="Not saved">{err}</Alert>}
      {problems.length > 0 && (
        <Alert kind="info" title="Before you can save">
          <ul>{problems.map((p) => <li key={p}>{p}</li>)}</ul>
        </Alert>
      )}
      <div className="cluster">
        <button type="button" className="btn btn-primary btn-lg" disabled={problems.length > 0 || save === "pending"} onClick={submit}>
          {save === "pending" ? "Saving..." : "Save toss and playing XIs"}
        </button>
        <SaveState state={save} />
      </div>
    </div>
  );
}
