import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { Alert, Async, Card, Empty, Icon, PageHead, StatusTag } from "../components/ui";
import { TournamentStatusTag } from "../components/manage/shared";
import { useLoad } from "../hooks/useLoad";
import { api } from "../lib/api";
import { ROLE_LABEL } from "../lib/auth";
import type { Fixture, IndexEntry, PublicUser, Tournament } from "../lib/domain";
import type { VoteEvaluation } from "../lib/engine/committee";
import { fmtDate, fmtDateTime, STAGE_TEXT } from "../lib/format";
import "../styles/manage.css";

interface TeamRef { id: string; name: string; shortCode: string }
interface DashData {
  user: PublicUser;
  tournaments: (IndexEntry & { retention: Tournament["retention"]; setupStep: number })[];
  myMatches: { matchId: string; tournamentId: string; tournamentName: string; fixture: Fixture; teamA: TeamRef | null; teamB: TeamRef | null }[];
  proposals: { tournamentId: string; tournamentName: string; proposal: { id: string; kind: string; reason: string; proposedByName: string; proposedAt: string; votes: number }; canVote: boolean; voted: boolean }[];
  caseVotes: { tournamentId: string; tournamentName: string; case: { id: string; matchId: string; caseType: string; outcomeLabel: string; proposedByName: string; notes: string }; canVote: boolean; voted: boolean; evaluation: VoteEvaluation }[];
  myTeams: { tournamentId: string; tournamentName: string; tournamentSlug: string; team: TeamRef; fixtures: Omit<Fixture, "scorekeeperId">[]; teams: TeamRef[] }[];
  openItems: { tournamentId: string; tournamentName: string; kind: string; message: string }[];
}

export default function DashboardPage() {
  const state = useLoad(() => api.get<DashData>("/dashboard"), []);
  return <Async state={state}>{(d) => <Dashboard d={d} />}</Async>;
}

const caseTitle = (c: string) => c.replaceAll("_", " ").replace(/^./, (x) => x.toUpperCase());

function Dashboard({ d }: { d: DashData }) {
  const { user } = d;
  const isOrg = user.role === "admin" || user.role === "organizer";
  const showMatches = user.role === "scorekeeper" || d.myMatches.length > 0;
  const showApprovals = user.role === "committee" || isOrg || d.proposals.length + d.caseVotes.length > 0;
  const showTeams = user.role === "captain" || d.myTeams.length > 0;
  const yourVote = d.proposals.filter((p) => p.canVote).length + d.caseVotes.filter((c) => c.canVote).length;
  const mine = d.tournaments.filter((x) => x.status !== "deleted");

  return (
    <div>
      <PageHead
        title={`Welcome, ${user.name}`}
        subtitle={`Signed in as ${ROLE_LABEL[user.role]}. Here is what needs you next.`}
        actions={isOrg ? <Link className="btn btn-primary" to="/dashboard/new"><Icon name="plus" />Create a tournament</Link> : undefined}
      />

      {d.openItems.length > 0 && (
        <section className="dash-section" aria-labelledby="h-attn">
          <h2 id="h-attn">Needs your attention</h2>
          {d.openItems.map((o, i) => (
            <Alert key={i} kind="warning" title={o.tournamentName}>
              {o.message} <Link to={`/dashboard/t/${o.tournamentId}?tab=lifecycle`}>Open lifecycle settings</Link>
            </Alert>
          ))}
        </section>
      )}

      {showApprovals && yourVote > 0 && (
        <Alert kind="info" title={`${yourVote} item(s) waiting for your vote`}>Open them in the approvals section below.</Alert>
      )}

      {isOrg && (
        <section className="dash-section" aria-labelledby="h-t">
          <h2 id="h-t">Your tournaments</h2>
          {mine.length === 0 ? (
            <Empty title="You have not created a tournament yet" action={<Link className="btn btn-primary" to="/dashboard/new">Create a tournament</Link>}>
              A short guided setup takes you from the basics to a published tournament: details, rules, teams, fixtures, committee, publish.
            </Empty>
          ) : (
            <div className="stack">
              {mine.map((t) => {
                const step = Math.min(Math.max(t.setupStep, 1), 6);
                return (
                  <Card key={t.id}>
                    <div className="dash-item">
                      <div className="dash-item__main">
                        <div className="dash-item__title">{t.name} <span className="muted">{t.season}</span></div>
                        <div className="dash-item__meta">{fmtDate(t.startDate)} to {fmtDate(t.endDate)}{t.location ? ` - ${t.location}` : ""}</div>
                        <div style={{ marginTop: "var(--space-xs)" }}><TournamentStatusTag status={t.status} /></div>
                        {t.status === "draft" && (
                          <div className="setup-progress">
                            <div className="progress" role="progressbar" aria-label={`Setup progress for ${t.name}`} aria-valuemin={0} aria-valuemax={6} aria-valuenow={step - 1}><span style={{ width: `${((step - 1) / 6) * 100}%` }} /></div>
                            <div className="text-caption muted">Setup: step {step} of 6</div>
                          </div>
                        )}
                      </div>
                      <div className="dash-item__actions">
                        {t.status === "draft" ? (
                          <Link className="btn btn-primary" to={`/dashboard/t/${t.id}`}>Continue setup</Link>
                        ) : (
                          <Link className="btn btn-primary" to={`/dashboard/t/${t.id}`}>Manage</Link>
                        )}
                        {t.status !== "draft" && <Link className="btn btn-secondary" to={`/t/${t.slug}`}>Public page</Link>}
                      </div>
                    </div>
                  </Card>
                );
              })}
            </div>
          )}
        </section>
      )}

      {showApprovals && (
        <section className="dash-section" aria-labelledby="h-a">
          <h2 id="h-a">{user.role === "committee" ? "Waiting for your vote" : "Pending approvals"}</h2>
          {d.proposals.length + d.caseVotes.length === 0 ? (
            <Empty title="Nothing is waiting for a vote">
              {user.role === "committee" ? "When a rulebook, a rule change or a match case needs the committee, it will appear here." : "Rulebook proposals and match cases waiting on the committee will appear here."}
            </Empty>
          ) : (
            <div className="stack">
              {d.proposals.map((p) => (
                <Card key={`p${p.proposal.id}`}>
                  <div className="dash-item">
                    <div className="dash-item__main">
                      <div className="dash-item__title">{p.proposal.kind === "amendment" ? "Rule change" : "Rulebook"}: {p.tournamentName}</div>
                      <div className="dash-item__meta">Proposed by {p.proposal.proposedByName} on {fmtDate(p.proposal.proposedAt)}. {p.proposal.reason}</div>
                      <VoteTag canVote={p.canVote} voted={p.voted} />
                    </div>
                    <Link className={`btn ${p.canVote ? "btn-primary" : "btn-secondary"}`} to={`/dashboard/t/${p.tournamentId}?tab=rules`}>{p.canVote ? "Review and vote" : "View"}</Link>
                  </div>
                </Card>
              ))}
              {d.caseVotes.map((c) => {
                const cast = c.evaluation.approve + c.evaluation.reject + c.evaluation.abstain;
                return (
                  <Card key={`c${c.case.id}`}>
                    <div className="dash-item">
                      <div className="dash-item__main">
                        <div className="dash-item__title">Match case: {caseTitle(c.case.caseType)} - {c.case.outcomeLabel}</div>
                        <div className="dash-item__meta">{c.tournamentName}. Proposed by {c.case.proposedByName}. {cast} of {c.evaluation.eligible} votes cast.</div>
                        <VoteTag canVote={c.canVote} voted={c.voted} />
                      </div>
                      <Link className={`btn ${c.canVote ? "btn-primary" : "btn-secondary"}`} to={`/dashboard/t/${c.tournamentId}?tab=cases`}>{c.canVote ? "Review and vote" : "View"}</Link>
                    </div>
                  </Card>
                );
              })}
            </div>
          )}
        </section>
      )}

      {showMatches && (
        <section className="dash-section" aria-labelledby="h-m">
          <h2 id="h-m">Your matches to score</h2>
          {d.myMatches.length === 0 ? (
            <Empty title="No matches assigned to you yet">When an organizer assigns you a match in a published tournament, it will show up here with a Start scoring button.</Empty>
          ) : (
            <div className="stack">
              {d.myMatches.map((m) => {
                const f = m.fixture;
                const liveNow = f.status === "live" || f.status === "innings_break";
                const label = liveNow ? "Continue scoring" : f.status === "scheduled" || f.status === "toss_pending" ? "Start scoring" : "Open match";
                return (
                  <Card key={m.matchId}>
                    <div className="stack">
                      <div>
                        <div className="dash-item__title">{m.teamA?.name ?? "Team A"} v {m.teamB?.name ?? "Team B"}</div>
                        <div className="dash-item__meta">{m.tournamentName} - {STAGE_TEXT[f.stage] ?? f.stage}{f.round ? `, ${f.round}` : ""}</div>
                        <div className="dash-item__meta">{fmtDateTime(f.scheduledAt)}{f.venue ? ` - ${f.venue}` : ""}</div>
                        <div style={{ marginTop: "var(--space-xs)" }}><StatusTag status={f.status} /></div>
                      </div>
                      <Link className="btn btn-primary btn-lg btn-block" to={`/dashboard/score/${m.matchId}`}>{label}</Link>
                    </div>
                  </Card>
                );
              })}
            </div>
          )}
        </section>
      )}

      {showTeams && (
        <section className="dash-section" aria-labelledby="h-c">
          <h2 id="h-c">Your team</h2>
          {d.myTeams.length === 0 ? (
            <Empty title="No team is linked to your account yet">Ask the organizer to choose you as the captain of your team. Once the tournament is published, your fixtures and results appear here.</Empty>
          ) : (
            <div className="stack">
              {d.myTeams.map((mt) => {
                const names = Object.fromEntries(mt.teams.map((x) => [x.id, x.name]));
                const fx = [...mt.fixtures].sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt));
                return (
                  <Card key={`${mt.tournamentId}${mt.team.id}`} title={`${mt.team.name} (${mt.team.shortCode})`} actions={<Link className="btn btn-secondary btn-sm" to={`/t/${mt.tournamentSlug}`}>{mt.tournamentName}</Link>}>
                    {fx.length === 0 ? (
                      <p className="muted">No fixtures for your team yet.</p>
                    ) : (
                      <ul className="list-plain">
                        {fx.map((f) => {
                          const opp = names[f.teamAId === mt.team.id ? f.teamBId : f.teamAId] ?? "Opponent";
                          return (
                            <li key={f.id}>
                              <div className="dash-item">
                                <div className="dash-item__main">
                                  <div className="dash-item__title">vs {opp}</div>
                                  <div className="dash-item__meta">{fmtDateTime(f.scheduledAt)}{f.venue ? ` - ${f.venue}` : ""}</div>
                                  {f.resultSummary && <div className="text-small">{f.resultSummary}</div>}
                                </div>
                                <span className="dash-item__actions">
                                  <StatusTag status={f.status} />
                                  <Link className="btn btn-secondary btn-sm" to={`/m/${mt.tournamentId}_${f.id}`}>Match page</Link>
                                </span>
                              </div>
                            </li>
                          );
                        })}
                      </ul>
                    )}
                    <p className="hint">Think a result is wrong? Open the match page for the scorecard and ball-by-ball record, and tell your organizer or committee chair so they can raise a case.</p>
                  </Card>
                );
              })}
            </div>
          )}
        </section>
      )}

      {!isOrg && !showMatches && !showApprovals && !showTeams && <Empty title="Nothing to do yet">Your tasks will appear here once an organizer adds you to a tournament.</Empty>}
    </div>
  );
}

function VoteTag({ canVote, voted }: { canVote: boolean; voted: boolean }): ReactNode {
  return (
    <div style={{ marginTop: "var(--space-xs)" }}>
      {canVote ? <span className="tag tag--warn"><Icon name="alert" />Your vote is needed</span> : voted ? <span className="tag tag--ok"><Icon name="check" />You have voted</span> : <span className="tag"><Icon name="clock" />Waiting on the committee</span>}
    </div>
  );
}
