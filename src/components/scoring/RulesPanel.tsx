import type { ManageData } from "./shared";

/** Plain-language rules for this match. Open until the first ball, collapsed afterwards. */
export function RulesPanel({ data }: { data: ManageData }) {
  const started = data.snapshot.version > 0;
  return (
    <details className="how rules-panel" open={!started} key={started ? "started" : "before"}>
      <summary>Rules for this match (plain language)</summary>
      <div className="stack">
        {data.rulesSummary.map((s) => (
          <section key={s.title}>
            <h4 style={{ marginBottom: "var(--space-xs)" }}>{s.title}</h4>
            <ul className="text-small" style={{ margin: 0, paddingLeft: "var(--space-lg)" }}>
              {s.items.map((i) => (
                <li key={i}>{i}</li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </details>
  );
}
