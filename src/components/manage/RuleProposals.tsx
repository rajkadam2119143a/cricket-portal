import { useState } from "react";
import { Card, ConfirmDialog, Icon, useToast } from "../ui";
import { api, errMsg } from "../../lib/api";
import { fmtDateTime } from "../../lib/format";
import { evaluateVotes, type VoteChoice } from "../../lib/engine/committee";
import type { RuleProposal, RulebookVersion, Tournament } from "../../lib/domain";
import type { Ruleset } from "../../lib/engine/rules";
import { RulesSummary } from "./RuleField";
import { diffRulesets } from "./ruleText";
import { GovernanceNote, VoteForm, VoteProgress, VoteTable, VOTE_TEXT } from "./VotePanel";
import "../../styles/rules.css";

export function ProposalStatusTag({ status }: { status: RuleProposal["status"] }) {
  const cls = status === "approved" ? "tag--ok" : status === "rejected" ? "tag--danger" : status === "withdrawn" ? "tag--done" : "tag--warn";
  const icon = status === "approved" ? "check" : status === "rejected" ? "x" : status === "withdrawn" ? "undo" : "clock";
  const text = status === "pending" ? "Waiting for votes" : status === "approved" ? "Approved" : status === "rejected" ? "Rejected" : "Withdrawn";
  return (
    <span className={`tag ${cls}`}>
      <Icon name={icon} />
      {text}
    </span>
  );
}

export function ProposalCard({ p, t, baseRuleset, userId, canManage, locked, onChanged }: { p: RuleProposal; t: Tournament; baseRuleset: Ruleset | null; userId: string | undefined; canManage: boolean; locked: boolean; onChanged: () => Promise<void> }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [changing, setChanging] = useState(false);
  const [confirmWithdraw, setConfirmWithdraw] = useState(false);
  const pending = p.status === "pending";
  const member = t.committee.members.find((m) => m.userId === userId);
  const canVote = pending && !!member && member.role !== "observer";
  const mine = p.votes.filter((v) => v.memberId === userId);
  const last = mine[mine.length - 1];
  const ev = evaluateVotes(t.committee, p.votes);
  const changes = diffRulesets(baseRuleset, p.ruleset);

  const vote = async (choice: VoteChoice, note: string) => {
    setBusy(true);
    try {
      await api.post(`/tournaments/${t.id}/rules/proposals/${p.id}/votes`, { vote: choice, ...(note ? { note } : {}) });
      toast(`Your vote (${VOTE_TEXT[choice].toLowerCase()}) is recorded.`, "success");
      setChanging(false);
      await onChanged();
    } catch (e) {
      toast(errMsg(e), "error");
    } finally {
      setBusy(false);
    }
  };
  const withdraw = async () => {
    setBusy(true);
    try {
      await api.post(`/tournaments/${t.id}/rules/proposals/${p.id}/withdraw`, {});
      toast("The proposal was withdrawn. You can edit the draft and send it again.", "success");
      setConfirmWithdraw(false);
      await onChanged();
    } catch (e) {
      toast(errMsg(e), "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card title={p.kind === "initial" ? "Initial rulebook" : "Rulebook amendment"} actions={<ProposalStatusTag status={p.status} />}>
      <dl className="kv text-small rules-meta">
        <dt>Sent by</dt>
        <dd>{p.proposedByName}, {fmtDateTime(p.proposedAt, t.timezone)}</dd>
        <dt>Why</dt>
        <dd>{p.reason}</dd>
        <dt>Applies to</dt>
        <dd>{p.scope}</dd>
        {p.kind === "amendment" && (
          <>
            <dt>Takes effect</dt>
            <dd>{fmtDateTime(p.effectiveFrom, t.timezone)}</dd>
          </>
        )}
        {!pending && (
          <>
            <dt>Decision</dt>
            <dd>{p.decisionReason || (p.status === "withdrawn" ? "Withdrawn by the organizer." : "-")}{p.decidedAt ? ` (${fmtDateTime(p.decidedAt, t.timezone)})` : ""}</dd>
          </>
        )}
      </dl>

      {pending && (
        <div className="rules-section">
          <VoteProgress ev={ev} gov={t.committee} status={p.status} />
          <GovernanceNote gov={t.committee} />
        </div>
      )}

      {changes.length > 0 && (
        <details className="how rules-section" open={pending}>
          <summary>What changes from the current rulebook ({changes.length})</summary>
          <ul className="rules-list text-small">
            {changes.map((c) => (
              <li key={c.label}>
                <strong>{c.label}:</strong> {c.from} <span aria-label="changed to">&rarr;</span> {c.to}
              </li>
            ))}
          </ul>
        </details>
      )}
      <details className="how rules-section">
        <summary>Read the full rulebook in plain words</summary>
        <RulesSummary ruleset={p.ruleset} />
      </details>

      <div className="rules-section">
        <h4>Votes</h4>
        <VoteTable votes={p.votes} timezone={t.timezone} />
      </div>

      {canVote && (!last || changing) && (
        <div className="rules-section">
          <h4>{last ? "Change your vote" : "Your vote"}</h4>
          <VoteForm allowAbstain={t.committee.allowAbstain} busy={busy} previous={last?.vote} onVote={(c, n) => void vote(c, n)} />
        </div>
      )}
      {canVote && last && !changing && (
        <p className="rules-section cluster">
          <span>You voted <strong>{VOTE_TEXT[last.vote].toLowerCase()}</strong>.</span>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => setChanging(true)}>Change my vote</button>
        </p>
      )}
      {pending && !canVote && member?.role === "observer" && <p className="text-small text-muted">You are an observer on this committee, so you can read but not vote.</p>}

      {pending && canManage && !locked && (
        <div className="rules-section">
          <button type="button" className="btn btn-secondary" onClick={() => setConfirmWithdraw(true)} disabled={busy}>Withdraw this proposal</button>
          <ConfirmDialog open={confirmWithdraw} title="Withdraw this proposal?" confirmLabel="Withdraw proposal" destructive busy={busy} onConfirm={() => void withdraw()} onCancel={() => setConfirmWithdraw(false)}>
            <p>The committee will no longer be able to vote on it, and votes already cast are kept in the record. You can edit the draft and send it again.</p>
          </ConfirmDialog>
        </div>
      )}
    </Card>
  );
}

/* ---------- Approved versions ---------- */
export function VersionHistory({ versions, activeVersion, timezone }: { versions: RulebookVersion[]; activeVersion: number | null; timezone: string }) {
  if (!versions.length) return null;
  const sorted = [...versions].sort((a, b) => b.version - a.version);
  return (
    <Card title="Approved rulebook versions">
      <p className="text-small text-muted">Each version is kept forever. A match uses the rules that were in force when it started; completed matches are never recalculated.</p>
      <div className="table-wrap">
        <table className="stackable">
          <thead>
            <tr>
              <th>Version</th>
              <th>Approved</th>
              <th>Reason</th>
              <th>Applies to</th>
              <th>Takes effect</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {sorted.map((v) => {
              const active = v.version === activeVersion;
              const future = Date.parse(v.effectiveFrom) > Date.now();
              return (
                <tr key={v.version} className={active ? "rules-version--active" : undefined}>
                  <td data-label="Version" className="cell-title">Version {v.version}</td>
                  <td data-label="Approved">{fmtDateTime(v.approvedAt, timezone)}</td>
                  <td data-label="Reason">{v.reason}</td>
                  <td data-label="Applies to">{v.scope}</td>
                  <td data-label="Takes effect">{fmtDateTime(v.effectiveFrom, timezone)}</td>
                  <td data-label="Status">
                    {active ? (
                      <span className="tag tag--ok"><Icon name="check" />In force now</span>
                    ) : future ? (
                      <span className="tag tag--warn"><Icon name="clock" />Starts later</span>
                    ) : (
                      <span className="tag tag--done"><Icon name="undo" />Replaced</span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Card>
  );
}
