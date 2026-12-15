import type { ExtraType } from "../../lib/engine/types";
import { Icon } from "../ui";
import { extraLabel } from "./shared";

interface PadProps {
  boundaryValues: number[];
  disabled: boolean;
  ranFour: boolean;
  onToggleRanFour: () => void;
  onRuns: (runs: number, boundary: boolean) => void;
  onExtra: (e: ExtraType) => void;
  onWicket: () => void;
  onPenalty: () => void;
  onRetire: () => void;
}

const spoken = (n: number, boundary: boolean, ranFour: boolean) =>
  boundary ? `${n === 4 ? "Four" : n === 6 ? "Six" : n} runs, boundary` : n === 0 ? "Dot ball, no runs" : `${n} run${n === 1 ? "" : "s"}${n === 4 && ranFour ? ", all run, no boundary" : ""}`;

/** One-tap pad. Every button has a visible text caption; boundary and wicket states are never colour alone. */
export function ScoringPad({ boundaryValues, disabled, ranFour, onToggleRanFour, onRuns, onExtra, onWicket, onPenalty, onRetire }: PadProps) {
  const fourIsBoundary = boundaryValues.includes(4);
  return (
    <div className="stack-sm">
      <div className="console__pad" role="group" aria-label="Runs off the bat">
        {[0, 1, 2, 3, 4, 5, 6].map((n) => {
          const boundary = boundaryValues.includes(n) && !(n === 4 && ranFour);
          const cap = boundary ? "boundary" : n === 0 ? "dot ball" : n === 4 && ranFour ? "ran 4" : "run" + (n === 1 ? "" : "s");
          return (
            <button
              key={n}
              type="button"
              data-pad={`run-${n}`}
              className={`pad-btn${boundary ? " pad-btn--boundary" : ""}`}
              disabled={disabled}
              aria-label={spoken(n, boundary, ranFour)}
              onClick={() => onRuns(n, boundary)}
            >
              {n}
              <small>{cap}</small>
            </button>
          );
        })}
        {fourIsBoundary ? (
          <button type="button" data-pad="ran-four" className="pad-btn pad-btn--extra" aria-pressed={ranFour} disabled={disabled} onClick={onToggleRanFour}>
            {ranFour && <Icon name="check" />}
            Ran 4
            <small>{ranFour ? "on: next 4 is run" : "tick, then tap 4"}</small>
          </button>
        ) : (
          <span aria-hidden="true" />
        )}
      </div>
      <div className="console__pad" role="group" aria-label="Extras">
        {(["wide", "no_ball", "bye", "leg_bye"] as ExtraType[]).map((e) => (
          <button key={e} type="button" data-pad={e} className="pad-btn pad-btn--extra" disabled={disabled} onClick={() => onExtra(e)}>
            {extraLabel(e)}
          </button>
        ))}
      </div>
      <div className="console__pad" role="group" aria-label="Wicket and other actions">
        <button type="button" data-pad="wicket" className="pad-btn pad-btn--wicket pad-btn--span2" disabled={disabled} onClick={onWicket}>
          <span className="pad-btn__row">
            <Icon name="wicket" />
            Wicket
          </span>
          <small>out, run out, stumped...</small>
        </button>
        <button type="button" data-pad="penalty" className="pad-btn pad-btn--extra" disabled={disabled} onClick={onPenalty}>
          Penalty runs
        </button>
        <button type="button" data-pad="retire" className="pad-btn pad-btn--extra" disabled={disabled} onClick={onRetire}>
          Retire batter
        </button>
      </div>
    </div>
  );
}
