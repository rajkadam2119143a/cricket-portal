import { forwardRef } from "react";
import { Card } from "../ui";
import { bowlerOptions, ChoiceGroup, oversOf, type Names, type Situation } from "./shared";

/**
 * Shown right after an over ends. The chosen bowler is attached to the next delivery
 * (the server needs the bowler on the first ball of every over).
 */
export const NextBowler = forwardRef<HTMLHeadingElement, { sit: Situation; names: Names; value: string; onChange: (id: string) => void; disabled?: boolean }>(function NextBowler({ sit, names, value, onChange, disabled }, ref) {
  const opts = bowlerOptions(sit);
  if (value) {
    return (
      <Card tint>
        <div className="cluster cluster--between">
          <p style={{ margin: 0 }}>
            <b>Next over:</b> {names(value)} will bowl.
          </p>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => onChange("")} disabled={disabled}>
            Change bowler
          </button>
        </div>
      </Card>
    );
  }
  return (
    <section className="card card--tint" aria-labelledby="next-bowler-h">
      <h3 id="next-bowler-h" ref={ref} tabIndex={-1} className="card__title">
        Over complete - who bowls the next over?
      </h3>
      <p className="hint" style={{ marginTop: 0 }}>
        Pick the bowler, then score the first ball. Players who cannot bowl are greyed out with the reason.
      </p>
      <ChoiceGroup
        legend="Next bowler"
        value={value}
        onChange={onChange}
        wide
        items={opts.map((o) => ({
          value: o.id,
          label: names(o.id),
          hint: o.reason ?? (o.balls ? `${oversOf(o.balls)} overs so far` : "not bowled yet"),
          disabled: !!o.reason || disabled,
        }))}
      />
    </section>
  );
});
