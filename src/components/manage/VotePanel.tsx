import { useState } from "react";
import { Icon } from "../ui";
import { fmtDateTime } from "../../lib/format";
import { latestVotes, type Governance, type Vote, type VoteChoice, type VoteEvaluation } from "../../lib/engine/committee";
import "../../styles/rules.css";

export const VOTE_TEXT: Record<VoteChoice, string> = { approve: "Approve", reject: "Reject", abstain: "Abstain" };
const VOTE_ICON: Record<VoteChoice, string> = { approve: "check", reject: "x", abstain: "info" };
const THRESHOLD_TEXT = { majority: "a majority of the votes", two_thirds: "at least two-thirds of the votes", unanimous: "every vote to approve" } as const;

export function VoteTag({ vote }: { vote: VoteChoice }) {
  return (
    <span className={`tag ${vote === "approve" ? "tag--ok" : vote === "reject" ? "tag--danger" : "tag--done"}`}>
      <Icon name={VOTE_ICON[vote]} />
      {VOTE_TEXT[vote]}
    </span>
  );
}

/** The committee's voting policy in plain words. */
export function governanceWords(g: Governance): string[] {
  const voters = g.members.filter((m) => m.role !== "observer").length;
  const out = [
    `${voters} voting member${voters === 1 ? "" : "s"}. At least ${g.quorum} must vote before a decision counts${g.allowAbstain ? " (abstaining counts as voting)" : ""}.`,
    `Approval needs ${THRESHOLD_TEXT[g.threshold]}.`,
  ];
  if (g.chairCastingVote) out.push("If the votes are level, the chair's vote decides.");
  out.push(g.allowAbstain ? "Members may abstain." : "Members cannot abstain.");
  if (g.recuseInvolved) out.push("A member who is involved in a case must step aside from that case.");
  return out;
}

export function GovernanceNote({ gov }: { gov: Governance }) {
  return (
    <details className="how">
      <summary>How the committee decides</summary>
      <ul className="text-small rules-list">
        {governanceWords(gov).map((l) => (
          <li key={l}>{l}</li>
        ))}
      </ul>
    </details>
  );
}

/** "2 of 3 votes cast, quorum 2, needs a majority." */
export function progressText(ev: VoteEvaluation, gov: Governance): string {
  const cast = ev.approve + ev.reject + ev.abstain;
  const need = gov.threshold === "majority" ? "needs a majority" : gov.threshold === "two_thirds" ? "needs two-thirds" : "needs every vote to approve";
  return `${cast} of ${ev.eligible} votes cast, quorum ${gov.quorum}, ${need}.`;
}

export function VoteProgress({ ev, gov, status }: { ev: VoteEvaluation; gov: Governance; status: string }) {
  const cast = ev.approve + ev.reject + ev.abstain;
  const pct = ev.eligible ? Math.min(100, Math.round((cast / ev.eligible) * 100)) : 0;
  return (
    <div className="rules-progress">
      <p className="rules-progress__text">
        <strong>{progressText(ev, gov)}</strong>
      </p>
      <progress className="rules-meter" value={cast} max={Math.max(ev.eligible, 1)} aria-label="Votes cast">{pct}%</progress>
      <p className="text-small text-muted">
        {ev.approve} approve, {ev.reject} reject{gov.allowAbstain ? `, ${ev.abstain} abstain` : ""}. {status === "pending" ? ev.reason : ""}
      </p>
    </div>
  );
}

/** Every vote revision is shown; older ones are marked as replaced. */
export function VoteTable({ votes, timezone, current }: { votes: Vote[]; timezone: string; current?: Vote[] }) {
  if (!votes.length) return <p className="text-small text-muted">No votes yet.</p>;
  const latest = new Set((current ?? latestVotes(votes)).map((v) => `${v.memberId}|${v.at}`));
  return (
    <div className="table-wrap">
      <table className="stackable">
        <thead>
          <tr>
            <th>Member</th>
            <th>Vote</th>
            <th>Note</th>
            <th>When</th>
          </tr>
        </thead>
        <tbody>
          {votes.map((v, i) => (
            <tr key={`${v.memberId}-${v.at}-${i}`}>
              <td data-label="Member" className="cell-title">{v.memberName}</td>
              <td data-label="Vote">
                <VoteTag vote={v.vote} />
                {!latest.has(`${v.memberId}|${v.at}`) && <span className="text-caption text-muted"> replaced</span>}
              </td>
              <td data-label="Note">{v.note || "-"}</td>
              <td data-label="When" className="nowrap">{fmtDateTime(v.at, timezone)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Approve / Reject / Abstain with an optional note. */
export function VoteForm({ allowAbstain, busy, onVote, previous }: { allowAbstain: boolean; busy: boolean; onVote: (vote: VoteChoice, note: string) => void; previous?: VoteChoice }) {
  const [note, setNote] = useState("");
  const choices: VoteChoice[] = allowAbstain ? ["approve", "reject", "abstain"] : ["approve", "reject"];
  return (
    <div className="rules-vote stack-sm">
      <div className="field">
        <label htmlFor="vote-note">{previous ? "Reason for changing your vote (optional)" : "Note for the record (optional)"}</label>
        <textarea id="vote-note" rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
      </div>
      <div className="cluster">
        {choices.map((c) => (
          <button key={c} type="button" className={`btn ${c === "approve" ? "btn-primary" : "btn-secondary"}`} disabled={busy} onClick={() => onVote(c, note.trim())}>
            <Icon name={VOTE_ICON[c]} />
            {VOTE_TEXT[c]}
          </button>
        ))}
      </div>
    </div>
  );
}
