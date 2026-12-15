import { useMemo, useState } from "react";
import { ConfirmDialog, Icon, useToast } from "../ui";
import { api, errMsg } from "../../lib/api";
import { fmtDateTime, STAGE_TEXT, teamIndex } from "../../lib/format";
import { evaluateVotes, latestVotes, type VoteChoice } from "../../lib/engine/committee";
import type { DecisionCase } from "../../lib/domain";
import type { ManageData } from "../../lib/manageTypes";
import { CASE_TYPE_LABEL, describeEffect, humanize } from "./ruleText";
import { GovernanceNote, VoteForm, VoteProgress, VoteTable, VOTE_TEXT } from "./VotePanel";
import "../../styles/rules.css";

export const isOpenCase = (c: DecisionCase) => c.status === "pending" || c.status === "reopened";

export function CaseStatusTag({ status }: { status: DecisionCase["status"] }) {
  const cls = status === "approved" ? "tag--ok" : status === "rejected" ? "tag--danger" : status === "withdrawn" ? "tag--done" : "tag--warn";
  const icon = status === "approved" ? "check" : status === "rejected" ? "x" : status === "withdrawn" ? "undo" : status === "reopened" ? "undo" : "clock";
  const text = { pending: "Waiting for votes", approved: "Approved", rejected: "Rejected", withdrawn: "Withdrawn", reopened: "Reopened - waiting for votes" }[status];
  return (
    <span className={`tag ${cls}`}>
      <Icon name={icon} />
      {text}
    </span>
  );
}

export function matchTitle(data: ManageData, matchId: string): string {
  const f = data.fixtures.find((x) => `${data.tournament.id}_${x.id}` === matchId);
  if (!f) return "Match no longer in the fixture list";
  const idx = teamIndex(data.teams);
  const stage = f.round || STAGE_TEXT[f.stage] || f.stage;
  return `${idx[f.teamAId]?.name ?? "Team A"} vs ${idx[f.teamBId]?.name ?? "Team B"} (${stage}, ${fmtDateTime(f.scheduledAt, data.tournament.timezone)})`;
}

export default function CaseCard({ c, data, userId, appealsAllowed, canManage, onChanged }: { c: DecisionCase; data: ManageData; userId: string | undefined; appealsAllowed: boolean; canManage: boolean; onChanged: () => Promise<void> }) {
  const t = data.tournament;
  const gov = t.committee;
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [changing, setChanging] = useState(false);
  const [confirm, setConfirm] = useState<null | "withdraw" | "reopen">(null);
  const idx = useMemo(() => teamIndex(data.teams), [data.teams]);
  const open = isOpenCase(c);
  const teamName = c.teamId ? idx[c.teamId]?.name ?? "Unknown team" : null;

  // Votes only count from the most recent (re)opening; older ones stay on record.
  const roundStart = [...c.history].reverse().find((h) => h.action === "reopened")?.at ?? "";
  const roundVotes = c.votes.filter((v) => v.at >= roundStart);
  const ev = evaluateVotes(gov, roundVotes, c.involvedUserIds);
  const current = latestVotes(roundVotes);

  const member = gov.members.find((m) => m.userId === userId);
  const isVoter = !!member && member.role !== "observer";
  const recused = open && isVoter && gov.recuseInvolved && !!userId && c.involvedUserIds.includes(userId);
  const canVote = open && isVoter && !recused;
  const mine = roundVotes.filter((v) => v.memberId === userId);
  const last = mine[mine.length - 1];
  const canWithdraw = open && (canManage || c.proposedBy === userId);
  const canReopen = !open && (c.status === "approved" || c.status === "rejected") && appealsAllowed && (canManage || isVoter);

  const run = async (fn: () => Promise<unknown>, okText: string) => {
    setBusy(true);
    try {
      await fn();
      toast(okText, "success");
      setConfirm(null);
      setChanging(false);
      await onChanged();
    } catch (e) {
      toast(errMsg(e), "error");
    } finally {
      setBusy(false);
    }
  };
  const base = `/matches/${c.matchId}/decisions/${c.id}`;
  const vote = (choice: VoteChoice, note: string) => run(() => api.post(`${base}/votes`, { vote: choice, ...(note ? { note } : {}) }), `Your vote (${VOTE_TEXT[choice].toLowerCase()}) is recorded.`);

  const rulingTitle = c.status === "approved" ? "Approved ruling" : c.status === "pending" ? "Proposed ruling" : c.status === "reopened" ? "Ruling under appeal" : c.status === "rejected" ? "Proposed ruling (rejected)" : "Proposed ruling (withdrawn)";
  const calc = c.originalCalculated;

  return (
    <article className="card rules-case" aria-label={`${CASE_TYPE_LABEL[c.caseType] ?? humanize(c.caseType)} case`}>
      <header className="cluster cluster--between">
        <div>
          <h3 className="card__title">{CASE_TYPE_LABEL[c.caseType] ?? humanize(c.caseType)}</h3>
          <p className="text-small text-muted">{matchTitle(data, c.matchId)}</p>
        </div>
        <CaseStatusTag status={c.status} />
      </header>

      <div className="grid grid-2 rules-compare">
        <section className="rules-compare__col" aria-label="Original calculated result">
          <h4>Calculated from the scorebook</h4>
          <p>{calc ? calc.summary : "No calculated result was available when this case opened."}</p>
          {calc?.requiresCase && <p className="text-small text-muted">{calc.requiresCase.reason}</p>}
        </section>
        <section className="rules-compare__col rules-compare__col--ruling" aria-label={rulingTitle}>
          <h4>{rulingTitle}</h4>
          <p><strong>{c.outcomeLabel}</strong></p>
          {teamName && <p className="text-small">Team: {teamName}</p>}
          {c.adjustmentPoints !== null && c.adjustmentPoints !== undefined && c.effect.kind === "points_adjustment" && (
            <p className="text-small">Points: {c.adjustmentPoints > 0 ? "+" : ""}{c.adjustmentPoints}{teamName ? ` for ${teamName}` : ""}</p>
          )}
          <p className="text-small text-muted">{describeEffect(c.effect, undefined)}</p>
          {c.status === "approved" && <p className="text-small"><Icon name="check" /> Applied to the official result and the standings.</p>}
        </section>
      </div>

      <dl className="kv text-small rules-meta">
        <dt>Rule</dt>
        <dd>{c.ruleRef} (rulebook version {c.ruleVersion})</dd>
        <dt>Opened by</dt>
        <dd>{c.proposedByName}, {fmtDateTime(c.proposedAt, t.timezone)}</dd>
        <dt>Notes</dt>
        <dd>{c.notes || "-"}</dd>
        <dt>Evidence</dt>
        <dd>{c.evidence || "-"}</dd>
        {c.finalReason && (
          <>
            <dt>Final reason</dt>
            <dd>{c.finalReason}{c.decidedAt ? ` (${fmtDateTime(c.decidedAt, t.timezone)})` : ""}</dd>
          </>
        )}
      </dl>

      <div className="rules-section">
        <h4>Committee votes</h4>
        <VoteProgress ev={ev} gov={gov} status={open ? "pending" : c.status} />
        {!open && c.finalReason && <p className="text-small">{c.finalReason}</p>}
        <details className="how">
          <summary>Every vote and note ({c.votes.length})</summary>
          <VoteTable votes={c.votes} timezone={t.timezone} current={current} />
        </details>
      </div>

      {recused && (
        <div className="alert alert-info" role="status">
          <strong><Icon name="info" /> You are involved in this case and must recuse yourself.</strong>
          Another member of the committee will vote on it.
        </div>
      )}
      {canVote && (!last || changing) && (
        <div className="rules-section">
          <h4>{last ? "Change your vote" : "Your vote"}</h4>
          <VoteForm allowAbstain={gov.allowAbstain} busy={busy} previous={last?.vote} onVote={(ch, n) => void vote(ch, n)} />
          <GovernanceNote gov={gov} />
        </div>
      )}
      {canVote && last && !changing && (
        <p className="cluster">
          <span>You voted <strong>{VOTE_TEXT[last.vote].toLowerCase()}</strong>.</span>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => setChanging(true)}>Change my vote</button>
        </p>
      )}
      {open && member?.role === "observer" && <p className="text-small text-muted">You are an observer on this committee, so you can read this case but not vote.</p>}

      <div className="cluster rules-section">
        {canWithdraw && <button type="button" className="btn btn-secondary" onClick={() => setConfirm("withdraw")} disabled={busy}>Withdraw this case</button>}
        {canReopen && <button type="button" className="btn btn-secondary" onClick={() => setConfirm("reopen")} disabled={busy}>Reopen (appeal)</button>}
      </div>

      <details className="how rules-section">
        <summary>History ({c.history.length})</summary>
        <ol className="rules-timeline">
          {[...c.history].map((h, i) => (
            <li key={`${h.at}-${i}`}>
              <span className="text-caption text-muted">{fmtDateTime(h.at, t.timezone)}</span>
              <div><strong>{humanize(h.action)}</strong> by {h.by}</div>
              {h.note && <div className="text-small text-muted">{h.note}</div>}
            </li>
          ))}
        </ol>
      </details>

      <ConfirmDialog open={confirm === "withdraw"} title="Withdraw this case?" confirmLabel="Withdraw case" destructive busy={busy} reasonLabel="Reason for withdrawing" onCancel={() => setConfirm(null)} onConfirm={(reason) => void run(() => api.post(`${base}/withdraw`, { reason }), "The case was withdrawn.")}>
        <p>Voting stops and this case will not change the result. Votes already cast stay in the record.</p>
      </ConfirmDialog>
      <ConfirmDialog open={confirm === "reopen"} title="Reopen this case for an appeal?" confirmLabel="Reopen case" busy={busy} reasonLabel="Reason for reopening" onCancel={() => setConfirm(null)} onConfirm={(reason) => void run(() => api.post(`${base}/reopen`, { reason }), "The case was reopened. The committee can vote again.")}>
        <p>The committee votes again. The earlier decision and its votes stay on record. Until a new decision is made, tables that depend on this match are marked provisional.</p>
      </ConfirmDialog>
    </article>
  );
}
