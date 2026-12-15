import { useEffect, useRef, useState } from "react";
import type { DeliveryInput, ExtraType } from "../../lib/engine/types";
import { Alert } from "../ui";
import { BallSheet } from "./BallEditor";
import { NextBowler } from "./NextBowler";
import { PenaltySheet } from "./PenaltySheet";
import { RetireSheet } from "./RetireSheet";
import { ScoringPad } from "./ScoringPad";
import { emptyDraft, extraLabel, liveSituation, type Act, type ManageData, type Names } from "./shared";

type Sheet = { kind: "ball"; extra: ExtraType | null; wicket: boolean } | { kind: "penalty" } | { kind: "retire" };

/** The live scoring area: next-bowler picker, one-tap pad and the guided sheets. */
export function Console({ data, ready, act, names, teamName }: { data: ManageData; ready: boolean; act: Act; names: Names; teamName: (id: string | null) => string }) {
  const sit = liveSituation(data);
  const view = data.snapshot.view;
  const [ranFour, setRanFour] = useState(false);
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [nextBowler, setNextBowler] = useState("");
  const needsBowler = !!view?.needsNewBowler;
  const bowlerHead = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    if (!needsBowler) setNextBowler("");
    else if (ready) bowlerHead.current?.focus();
  }, [needsBowler, ready]);

  if (!sit) return <Alert kind="info">There is no innings in progress.</Alert>;
  const padOn = ready && (!needsBowler || !!nextBowler);
  const bowlerId = needsBowler ? nextBowler : undefined;
  const closeSheet = () => setSheet(null);

  function tapRuns(n: number, boundary: boolean) {
    const delivery: DeliveryInput = { batterRuns: n, boundary, extra: null, extraRuns: 0, ...(bowlerId ? { bowlerId } : {}) };
    setRanFour(false);
    void act({ event: { eventType: "delivery", delivery }, label: n === 0 ? "Dot ball" : boundary ? `${n === 4 ? "Four" : n === 6 ? "Six" : `${n} runs`}` : `${n} run${n === 1 ? "" : "s"}`, focusKey: `run-${n}` });
  }

  async function submitBall(delivery: DeliveryInput, label: string, focusKey: string, setErr: (m: string | null) => void) {
    setErr(null);
    const r = await act({ event: { eventType: "delivery", delivery }, label, focusKey });
    if (r.ok || r.retryable) closeSheet();
    else setErr(r.message);
  }

  return (
    <div className="console" aria-labelledby="console-heading">
      <h2 id="console-heading" tabIndex={-1} className="sr-only">
        Score the next ball
      </h2>
      {needsBowler && <NextBowler ref={bowlerHead} sit={sit} names={names} value={nextBowler} onChange={setNextBowler} disabled={!ready} />}
      {view?.freeHit && <p className="hint" style={{ margin: 0 }}>Free hit: the batter cannot be out except by run out or obstructing the field.</p>}
      <ScoringPad
        boundaryValues={data.rules.boundaryValues}
        disabled={!padOn}
        ranFour={ranFour}
        onToggleRanFour={() => setRanFour((x) => !x)}
        onRuns={tapRuns}
        onExtra={(e) => setSheet({ kind: "ball", extra: e, wicket: false })}
        onWicket={() => setSheet({ kind: "ball", extra: null, wicket: true })}
        onPenalty={() => setSheet({ kind: "penalty" })}
        onRetire={() => setSheet({ kind: "retire" })}
      />
      {!padOn && ready && needsBowler && <p className="hint" style={{ margin: 0 }}>Choose the next bowler above to enable the scoring buttons.</p>}

      {sheet?.kind === "ball" && (
        <BallSheetHost key={`${sheet.extra}-${sheet.wicket}`} sheet={sheet} sit={sit} names={names} bowlerId={bowlerId} onClose={closeSheet} submit={submitBall} />
      )}
      <PenaltySheet open={sheet?.kind === "penalty"} onClose={closeSheet} act={act} battingTeam={teamName(sit.inn.battingTeamId)} />
      <RetireSheet open={sheet?.kind === "retire"} onClose={closeSheet} act={act} sit={sit} names={names} />
    </div>
  );
}

function BallSheetHost({ sheet, sit, names, bowlerId, onClose, submit }: { sheet: { extra: ExtraType | null; wicket: boolean }; sit: NonNullable<ReturnType<typeof liveSituation>>; names: Names; bowlerId?: string; onClose: () => void; submit: (d: DeliveryInput, label: string, focusKey: string, setErr: (m: string | null) => void) => Promise<void> }) {
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const key = sheet.wicket ? "wicket" : (sheet.extra ?? "run");
  const title = sheet.wicket ? "Record a wicket" : sheet.extra ? `Record a ${extraLabel(sheet.extra).toLowerCase()}` : "Record the ball";
  return (
    <BallSheet
      open
      title={title}
      onClose={onClose}
      onCancel={onClose}
      sit={sit}
      names={names}
      bowlerId={bowlerId}
      initial={emptyDraft(sheet.extra, sheet.wicket)}
      startStep={sheet.wicket ? "wicket" : "ball"}
      busy={busy}
      error={err}
      onSubmit={async (d) => {
        setBusy(true);
        await submit(d, d.wicket ? `Wicket, ${d.wicket.type.replaceAll("_", " ")}` : d.extra ? extraLabel(d.extra) : "Ball", key, setErr);
        setBusy(false);
      }}
    />
  );
}
