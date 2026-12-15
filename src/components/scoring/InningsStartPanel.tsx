import { useState } from "react";
import { Alert, Card, SelectField } from "../ui";
import { plural, type Act, type ManageData, type Names } from "./shared";

const ordinal = (n: number) => (n === 1 ? "1st" : n === 2 ? "2nd" : `${n}th`);

/** Pick the openers and the opening bowler for the next innings (first innings, second innings or a super over). */
export function InningsStartPanel({ data, act, ready, names, teamName }: { data: ManageData; act: Act; ready: boolean; names: Names; teamName: (id: string | null) => string }) {
  const spec = data.progress.nextSpec;
  const [striker, setStriker] = useState("");
  const [nonStriker, setNonStriker] = useState("");
  const [bowler, setBowler] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (!spec) return null;

  const batting = data.match.xi[spec.battingTeamId] ?? [];
  const bowling = data.match.xi[spec.bowlingTeamId] ?? [];
  const regularDone = data.snapshot.state.innings.filter((i) => i.kind === "regular").length;
  const title = spec.kind === "super_over" ? "Start the super over" : `Start the ${ordinal(regularDone + 1)} innings`;
  const opts = (ids: string[], not?: string) => ids.filter((id) => id !== not).map((id) => ({ value: id, label: names(id) }));
  const valid = !!striker && !!nonStriker && !!bowler && striker !== nonStriker;

  async function start() {
    setBusy(true);
    setErr(null);
    const r = await act({ event: { eventType: "innings_start", strikerId: striker, nonStrikerId: nonStriker, bowlerId: bowler }, label: "Innings started", focusKey: "innings" });
    setBusy(false);
    if (!r.ok && !r.retryable) setErr(r.message);
  }

  return (
    <Card title={title}>
      <div className="stack">
        <ul className="summary-list">
          <li>
            <b>{teamName(spec.battingTeamId)}</b> bat, <b>{teamName(spec.bowlingTeamId)}</b> bowl.
          </li>
          <li>
            {plural(spec.oversLimit, "over")}; the innings ends after {plural(spec.wicketsLimit, "wicket")}.
          </li>
          {spec.target !== null && (
            <li>
              Target: <b>{spec.target}</b> - {teamName(spec.battingTeamId)} need {spec.target} runs from {spec.oversLimit * 6} balls.
            </li>
          )}
          {spec.kind === "super_over" && <li>The scores were level, so a super over decides the match.</li>}
        </ul>
        {err && <Alert kind="error" title="Could not start the innings">{err}</Alert>}
        <div className="field-row">
          <SelectField label="Striker (faces the first ball)" value={striker} onChange={setStriker} placeholder="Choose a batter" options={opts(batting, nonStriker)} />
          <SelectField label="Non-striker" value={nonStriker} onChange={setNonStriker} placeholder="Choose a batter" options={opts(batting, striker)} />
        </div>
        <SelectField label="Opening bowler" value={bowler} onChange={setBowler} placeholder="Choose a bowler" options={opts(bowling)} hint={`From ${teamName(spec.bowlingTeamId)}'s playing XI.`} />
        <div>
          <button type="button" className="btn btn-primary btn-lg" disabled={!valid || !ready || busy} onClick={start}>
            {busy ? "Starting..." : "Start innings"}
          </button>
        </div>
      </div>
    </Card>
  );
}
