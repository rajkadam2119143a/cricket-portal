import { fmtDate } from "../../lib/format";
import { Alert, Card, Empty, How } from "../ui";
import type { TournamentResponse } from "./types";

const ROLE: Record<string, string> = { chair: "Chair", voting: "Voting member", observer: "Observer (cannot vote)" };
const THRESHOLD: Record<string, string> = {
  majority: "A simple majority of the votes cast is needed.",
  two_thirds: "At least two thirds of the votes cast are needed.",
  unanimous: "Every vote cast must agree.",
};

const label = (k: string) => k.replace(/([A-Z])/g, " $1").replaceAll("_", " ").toLowerCase();
function flatten(v: unknown, path = ""): [string, string][] {
  if (v === null || v === undefined) return [[path, "none"]];
  if (Array.isArray(v)) return v.every((x) => typeof x !== "object" || x === null) ? [[path, v.map(String).join(", ") || "none"]] : v.flatMap((x, i) => flatten(x, `${path} ${i + 1}`));
  if (typeof v === "object") return Object.entries(v as Record<string, unknown>).flatMap(([k, x]) => flatten(x, path ? `${path} / ${label(k)}` : label(k)));
  if (typeof v === "boolean") return [[path, v ? "yes" : "no"]];
  return [[path, String(v)]];
}

export function RulesView({ rules, committee, tz }: { rules: TournamentResponse["rules"]; committee: TournamentResponse["committee"]; tz: string }) {
  const members = committee.members;
  return (
    <div className="stack-lg">
      <section className="stack" aria-labelledby="rules-h">
        <h2 id="rules-h">The rules in plain language</h2>
        {rules.draft && <Alert kind="warning" title="Draft rules">These rules have not been approved by the committee yet and may change.</Alert>}
        {rules.version !== null && <p className="muted text-small" style={{ margin: 0 }}>Showing rulebook version {rules.version}.</p>}
        {rules.summary.length ? (
          <div className="pub-grid">
            {rules.summary.map((s) => (
              <Card key={s.title} title={s.title}>
                <ul>{s.items.map((it) => <li key={it}>{it}</li>)}</ul>
              </Card>
            ))}
          </div>
        ) : (
          <Empty title="No rules published yet">The organizer has not published the rulebook.</Empty>
        )}
      </section>

      <section className="stack" aria-labelledby="gov-h">
        <h2 id="gov-h">Rules committee</h2>
        <p className="muted" style={{ margin: 0 }}>The committee decides disputes, abandoned or forfeited matches and rule changes. It can only choose from the outcomes the rulebook allows.</p>
        <Card title="Members">
          {members.length ? (
            <ul className="list-plain">
              {members.map((m, i) => (
                <li key={`${m.name}-${i}`}><b>{m.name}</b> - {ROLE[m.role] ?? m.role}</li>
              ))}
            </ul>
          ) : (
            <p className="muted" style={{ margin: 0 }}>No committee members have been named yet.</p>
          )}
        </Card>
        <Card title="How decisions are made">
          <dl className="kv pub-kv">
            <dt>Quorum</dt>
            <dd>At least {committee.quorum} vote{committee.quorum === 1 ? "" : "s"} must be cast before a decision counts.</dd>
            <dt>Approval needed</dt>
            <dd>{THRESHOLD[committee.threshold] ?? committee.threshold}</dd>
            <dt>Chair's casting vote</dt>
            <dd>{committee.chairCastingVote ? "Yes - if votes are tied the chair decides." : "No - the chair has no extra vote."}</dd>
            <dt>Abstaining</dt>
            <dd>{committee.allowAbstain ? "Members may abstain." : "Members must vote yes or no."}</dd>
            <dt>Conflicts of interest</dt>
            <dd>{committee.recuseInvolved ? "Members involved in a case do not vote on it." : "Involved members may still vote."}</dd>
          </dl>
        </Card>
      </section>

      <section className="stack" aria-labelledby="hist-h">
        <h2 id="hist-h">Rulebook history</h2>
        {rules.history.length ? (
          <div className="table-wrap">
            <table className="stackable">
              <caption className="sr-only">Rulebook versions</caption>
              <thead>
                <tr>
                  <th scope="col">Version</th>
                  <th scope="col">Approved</th>
                  <th scope="col">Applies from</th>
                  <th scope="col">What changed</th>
                  <th scope="col">Why</th>
                </tr>
              </thead>
              <tbody>
                {[...rules.history].reverse().map((h) => (
                  <tr key={h.version}>
                    <td data-label="Version" className="cell-title">Version {h.version}</td>
                    <td data-label="Approved">{fmtDate(h.approvedAt, tz)}</td>
                    <td data-label="Applies from">{fmtDate(h.effectiveFrom, tz)}</td>
                    <td data-label="What changed">{h.scope || "-"}</td>
                    <td data-label="Why">{h.reason || "-"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="muted" style={{ margin: 0 }}>No approved versions yet. Matches already completed always keep the rules they were played under.</p>
        )}
      </section>

      <How summary="Advanced: full rule values">
        <dl className="kv pub-kv">
          {flatten(rules.ruleset).map(([k, v]) => (
            <div key={k} style={{ display: "contents" }}>
              <dt>{k}</dt>
              <dd>{v}</dd>
            </div>
          ))}
        </dl>
      </How>
    </div>
  );
}
