import { useEffect, useRef, useState } from "react";
import type { DeliveryInput, ExtraType } from "../../lib/engine/types";
import { Alert, Dialog, SelectField } from "../ui";
import {
  BOWLER_ONLY,
  ChoiceGroup,
  dismissalOptions,
  describeDraft,
  endsInnings,
  extraLabel,
  incomingCandidates,
  plural,
  runsAllowedWithWicket,
  toDelivery,
  useStableCallback,
  validateBall,
  validateDraft,
  type Draft,
  type Names,
  type Situation,
} from "./shared";

type Step = "ball" | "wicket" | "review";

interface EditorProps {
  sit: Situation;
  names: Names;
  initial: Draft;
  startStep?: Step;
  /** Attached to the delivery (first ball of an over, or the original bowler when correcting). */
  bowlerId?: string;
  /** Always finish on the review step (corrections). */
  reviewAlways?: boolean;
  submitLabel?: string;
  busy?: boolean;
  error?: string | null;
  onSubmit: (d: DeliveryInput) => void;
  onCancel: () => void;
}

const STEP_TITLE: Record<Step, string> = { ball: "What happened on the ball?", wicket: "The wicket", review: "Check before saving" };

/**
 * Guided flow for any ball that is not a plain tap on the pad: extras (wide, no-ball, bye, leg-bye),
 * wickets (including run outs and wicket + extra combinations) and corrections.
 */
export function BallEditor({ sit, names, initial, startStep = "ball", bowlerId, reviewAlways, submitLabel = "Save ball", busy, error, onSubmit, onCancel }: EditorProps) {
  const { rules, inn } = sit;
  const [d, setD] = useState<Draft>(initial);
  const [step, setStep] = useState<Step>(startStep);
  const set = (p: Partial<Draft>) => setD((x) => ({ ...x, ...p }));
  const head = useRef<HTMLHeadingElement>(null);
  const first = useRef(true);

  const needReview = !!reviewAlways || d.hasWicket || (d.extra === "no_ball" && d.runs > 0);
  const steps: Step[] = ["ball", ...(d.hasWicket ? (["wicket"] as Step[]) : []), ...(needReview ? (["review"] as Step[]) : [])];
  const idx = Math.max(0, steps.indexOf(step));
  const isLast = idx === steps.length - 1;
  const problem = step === "ball" ? validateBall(d) : validateDraft(d, sit);

  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    head.current?.focus();
  }, [step]);

  const striker = inn.strikerId ?? "";
  const nonStriker = inn.nonStrikerId ?? "";
  const dOptions = dismissalOptions(rules, inn, d.extra);
  const anyDismissal = dOptions.some((o) => !o.disabledReason);
  const sizeMax = d.extra && d.extra !== "no_ball" ? 8 : 6;

  const setExtra = (extra: ExtraType | null) => {
    const keep = d.hasWicket && d.wType ? dismissalOptions(rules, inn, extra).find((o) => o.type === d.wType) : null;
    set({ extra, runs: 0, boundary: false, nbKind: "bat", ...(d.hasWicket && (!keep || keep.disabledReason) ? { wType: "" as const } : {}) });
  };
  const setType = (t: string) => {
    const type = t as Draft["wType"];
    const bowlerOnly = type !== "" && BOWLER_ONLY.includes(type);
    const noRuns = bowlerOnly && !(type === "caught" && rules.runsCountOnCatch);
    set({ wType: type, ...(bowlerOnly ? { wBatter: striker } : {}), ...(noRuns && d.extra === null ? { runs: 0 } : {}) });
  };
  const toggleWicket = (on: boolean) => {
    const runs = d.extra === null || d.boundary ? 0 : d.runs;
    set({ hasWicket: on, boundary: false, runs, wType: "", wBatter: "", wFielder: "", wIncoming: "" });
  };

  const next = () => {
    if (problem) return;
    if (isLast) onSubmit(toDelivery(d, bowlerId));
    else setStep(steps[idx + 1]);
  };
  const back = () => (idx === 0 ? onCancel() : setStep(steps[idx - 1]));

  /* ---- run options for the "ball" step ---- */
  const plain = [0, 1, 2, 3, 4, 5, 6].filter((n) => !((d.extra === "bye" || d.extra === "leg_bye") && n === 0 && !d.hasWicket));
  const boundaries = d.hasWicket ? [] : rules.boundaryValues.filter((v) => v <= sizeMax && !(d.extra === null && v > 6));
  const runItems = [
    ...plain.map((n) => ({ value: `${n}:0`, label: String(n), hint: n === 0 ? "none" : n === 4 || n === 6 ? "ran" : undefined })),
    ...boundaries.map((n) => ({ value: `${n}:1`, label: String(n), hint: "boundary" })),
  ];
  const runLegend =
    d.extra === null ? "Runs off the bat" : d.extra === "wide" ? `Extra runs besides the wide (the wide itself counts ${plural(rules.wideRuns, "run")})` : d.extra === "no_ball" ? `Runs off the no-ball (the no-ball itself counts ${plural(rules.noBallRuns, "run")})` : d.extra === "bye" ? "Byes run" : "Leg-byes run";

  const showRunsStep = !(d.extra === null && d.hasWicket);
  const candidates = incomingCandidates(sit);
  const ends = endsInnings(d, sit);
  const canHaveRuns = d.extra === null && runsAllowedWithWicket(d, rules);

  return (
    <div className="stack">
      <p className="text-caption muted" style={{ margin: 0 }}>
        Step {idx + 1} of {steps.length}
      </p>
      <h3 ref={head} tabIndex={-1} style={{ margin: 0 }}>
        {STEP_TITLE[step]}
      </h3>
      {inn.freeHit && <Alert kind="info" title="Free hit">Only a run out (or obstructing the field) can dismiss the batter.</Alert>}
      {error && <Alert kind="error" title="That was not saved">{error}</Alert>}

      {step === "ball" && (
        <>
          <ChoiceGroup
            legend="Type of ball"
            value={d.extra ?? "none"}
            onChange={(v) => setExtra(v === "none" ? null : (v as ExtraType))}
            items={[
              { value: "none", label: "Normal ball" },
              { value: "wide", label: extraLabel("wide"), hint: `${plural(rules.wideRuns, "run")} + extra` },
              { value: "no_ball", label: extraLabel("no_ball"), hint: `${plural(rules.noBallRuns, "run")} + extra` },
              { value: "bye", label: extraLabel("bye") },
              { value: "leg_bye", label: extraLabel("leg_bye") },
            ]}
          />
          {d.extra === "no_ball" && (
            <ChoiceGroup
              legend="Where did any runs come from?"
              value={d.nbKind}
              onChange={(v) => set({ nbKind: v as Draft["nbKind"], runs: 0, boundary: false })}
              items={[
                { value: "bat", label: "Off the bat" },
                { value: "bye", label: "Byes" },
                { value: "leg_bye", label: "Leg-byes" },
              ]}
              hint="Runs off a no-ball are either off the bat or byes / leg-byes, never both."
            />
          )}
          {showRunsStep && (
            <ChoiceGroup
              legend={runLegend}
              value={`${d.runs}:${d.boundary ? 1 : 0}`}
              onChange={(v) => {
                const [r, b] = v.split(":");
                set({ runs: Number(r), boundary: b === "1" });
              }}
              items={runItems}
              hint={d.boundary ? "Boundary: the ball reached the boundary, so the batters did not run." : "Choose \"ran\" numbers if the batters ran them, or a boundary value if it reached the rope."}
            />
          )}
          <div className="field">
            <label className="check">
              <input type="checkbox" checked={d.hasWicket} disabled={!anyDismissal && !d.hasWicket} onChange={(e) => toggleWicket(e.target.checked)} />
              <span>
                There was also a wicket on this ball
                {!anyDismissal && <span className="hint" style={{ display: "block" }}>No dismissal is allowed on this kind of ball under this tournament's rules.</span>}
                {d.extra === "wide" && anyDismissal && <span className="hint" style={{ display: "block" }}>For example a run out or stumping off a wide.</span>}
              </span>
            </label>
          </div>
        </>
      )}

      {step === "wicket" && (
        <>
          <ChoiceGroup
            legend="How was the batter out?"
            value={d.wType}
            onChange={setType}
            items={dOptions.map((o) => ({ value: o.type, label: o.label, hint: o.disabledReason ?? undefined, disabled: !!o.disabledReason }))}
          />
          <ChoiceGroup
            legend="Which batter is out?"
            value={d.wBatter}
            onChange={(v) => set({ wBatter: v })}
            items={[striker, nonStriker]
              .filter(Boolean)
              .map((id) => {
                const forced = !!d.wType && BOWLER_ONLY.includes(d.wType) && id !== striker;
                return { value: id, label: names(id), hint: forced ? "Only the batter on strike can be out this way" : id === striker ? "on strike" : "non-striker", disabled: forced };
              })}
          />
          {d.extra === null ? (
            canHaveRuns || d.wType === "" ? (
              <ChoiceGroup
                legend={d.wType === "run_out" ? "Runs completed before the run out" : "Runs completed before the dismissal"}
                value={String(d.runs)}
                onChange={(v) => set({ runs: Number(v) })}
                items={[0, 1, 2, 3, 4, 5, 6].map((n) => ({ value: String(n), label: String(n) }))}
                hint="Runs the batters completed. Choose 0 if none."
              />
            ) : (
              <p className="hint">No runs can be completed on this kind of dismissal.</p>
            )
          ) : (
            <p className="hint">Runs on this ball were set on the previous step ({d.runs}). Go back to change them.</p>
          )}
          {(d.wType === "caught" || d.wType === "stumped" || d.wType === "run_out" || d.wType === "") && (
            <SelectField
              label="Fielder (optional)"
              value={d.wFielder}
              onChange={(v) => set({ wFielder: v })}
              placeholder="No fielder recorded"
              options={sit.bowlingXI.map((id) => ({ value: id, label: names(id) }))}
              hint="Choose the fielder to give them credit for the catch, stumping or run out. If you leave this blank, no fielding credit is recorded."
            />
          )}
          {ends ? (
            <Alert kind="info">This wicket ends the innings, so no new batter is needed.</Alert>
          ) : candidates.length ? (
            <ChoiceGroup legend="Who comes in next?" value={d.wIncoming} onChange={(v) => set({ wIncoming: v })} items={candidates.map((id) => ({ value: id, label: names(id) }))} hint="Only players who have not yet batted are listed." />
          ) : (
            <Alert kind="warning">Everyone in the playing XI has already batted. Check the playing XI before continuing.</Alert>
          )}
        </>
      )}

      {step === "review" && (
        <>
          <ul className="summary-list" aria-label="Summary of this ball">
            {describeDraft(d, sit, names, bowlerId).map((l) => (
              <li key={l}>{l}</li>
            ))}
          </ul>
          <p className="hint">Press "{submitLabel}" to record it. You can still undo the last ball afterwards.</p>
        </>
      )}

      {problem && step !== "review" && (
        <p className="field-error" role="status" style={{ margin: 0 }}>
          {problem}
        </p>
      )}

      <div className="dialog__actions">
        <button type="button" className="btn btn-secondary" onClick={back} disabled={busy}>
          {idx === 0 ? "Cancel" : "Back"}
        </button>
        <button type="button" className="btn btn-primary" onClick={next} disabled={!!problem || busy}>
          {busy ? "Saving..." : isLast ? (step === "review" ? submitLabel : "Save ball") : "Next"}
        </button>
      </div>
    </div>
  );
}

/** Dialog wrapper that remounts the editor each time it opens. */
export function BallSheet({ open, title, onClose, ...rest }: { open: boolean; title: string; onClose: () => void } & EditorProps) {
  const close = useStableCallback(onClose);
  return (
    <Dialog open={open} title={title} onClose={close}>
      <BallEditor {...rest} />
    </Dialog>
  );
}
