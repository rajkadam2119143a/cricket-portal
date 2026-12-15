import type { BallRecord } from "../../lib/engine/types";

/** Delivery chips. The visible label is text (4, W, Wd...), never colour alone; each chip also has a spoken description. */
export function Balls({ balls, label = "Recent deliveries" }: { balls: BallRecord[]; label?: string }) {
  if (!balls.length) return <p className="muted text-small" style={{ margin: 0 }}>No deliveries yet.</p>;
  return (
    <ol className="balls" aria-label={label}>
      {balls.map((b) => (
        <li key={b.eventId} className={`ball${b.wicket ? " ball--wicket" : b.boundary ? " ball--boundary" : !b.legal ? " ball--extra" : ""}`} title={b.description}>
          <span aria-hidden="true">{b.label}</span>
          <span className="sr-only">{b.description}</span>
        </li>
      ))}
    </ol>
  );
}
