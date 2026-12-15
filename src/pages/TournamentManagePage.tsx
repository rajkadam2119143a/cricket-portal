import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { Alert, Async, ConfirmDialog, CopyLink, Icon, PageHead, TabPanel, Tabs, useToast } from "../components/ui";
import { useLoad } from "../hooks/useLoad";
import { api, errMsg } from "../lib/api";
import { tournamentUrl } from "../lib/format";
import type { ManageData } from "../lib/manageTypes";
import { TournamentStatusTag } from "../components/manage/shared";
import DetailsStep from "../components/manage/DetailsStep";
import RulesStep from "../components/manage/RulesStep";
import TeamsStep from "../components/manage/TeamsStep";
import FixturesStep from "../components/manage/FixturesStep";
import CommitteeStep from "../components/manage/CommitteeStep";
import PublishStep from "../components/manage/PublishStep";
import MatchesPanel from "../components/manage/MatchesPanel";
import CasesPanel from "../components/manage/CasesPanel";
import LifecyclePanel from "../components/manage/LifecyclePanel";
import AuditPanel from "../components/manage/AuditPanel";
import "../styles/manage.css";

const STEPS = [
  { key: "tournament", label: "Tournament", help: "Name, dates, venues and time zone." },
  { key: "rules", label: "Rules", help: "How the game is played and scored. The committee approves it." },
  { key: "teams", label: "Teams & players", help: "Add teams and their squads." },
  { key: "fixtures", label: "Fixtures", help: "Schedule the matches and assign scorekeepers." },
  { key: "committee", label: "Committee", help: "Who votes on rules and special cases." },
  { key: "publish", label: "Publish", help: "Check everything and go public." },
] as const;
type StepKey = (typeof STEPS)[number]["key"];

type TabKey = "overview" | "rules" | "teams" | "fixtures" | "cases" | "lifecycle" | "audit";
const MANAGE_TABS: { key: TabKey; label: string }[] = [
  { key: "overview", label: "Overview & matches" },
  { key: "rules", label: "Rules" },
  { key: "teams", label: "Teams" },
  { key: "fixtures", label: "Fixtures" },
  { key: "cases", label: "Cases" },
  { key: "lifecycle", label: "Lifecycle" },
  { key: "audit", label: "Audit" },
];
const STAFF_TABS: { key: TabKey; label: string }[] = [
  { key: "rules", label: "Rules" },
  { key: "cases", label: "Cases" },
];

export default function TournamentManagePage() {
  const { id = "" } = useParams();
  const state = useLoad(() => api.get<ManageData>(`/tournaments/${id}`), [id]);
  return <Async state={state}>{(data) => <Manager data={data} reload={state.reload} />}</Async>;
}

function Manager({ data, reload }: { data: ManageData; reload: () => Promise<void> }) {
  const t = data.tournament;
  const draftWizard = t.status === "draft" && data.canManage;
  const isPublic = t.status !== "draft" && t.status !== "deleted";
  return (
    <div>
      <PageHead
        title={t.name}
        subtitle={`${t.season}${t.location ? ` - ${t.location}` : ""}`}
        actions={
          <>
            <TournamentStatusTag status={t.status} />
            {isPublic ? (
              <>
                <Link className="btn btn-secondary btn-sm" to={`/t/${t.slug}`}><Icon name="link" />Public page</Link>
                <CopyLink url={tournamentUrl(t.slug)} />
              </>
            ) : null}
            <Link className="btn btn-secondary btn-sm" to="/dashboard">Back to dashboard</Link>
          </>
        }
      />
      {draftWizard ? <Wizard data={data} reload={reload} /> : <Tabbed data={data} reload={reload} />}
    </div>
  );
}

/* ------------------------------------------------------------------ guided setup (draft) */
function Wizard({ data, reload }: { data: ManageData; reload: () => Promise<void> }) {
  const t = data.tournament;
  const toast = useToast();
  const [sp, setSp] = useSearchParams();
  const dirtyRef = useRef(false);
  const onDirty = useCallback((d: boolean) => { dirtyRef.current = d; }, []);
  const [leaveTo, setLeaveTo] = useState<(() => void) | null>(null);
  const [busy, setBusy] = useState(false);

  const furthest = Math.min(Math.max(t.setupStep, 1), STEPS.length) - 1;
  const asked = STEPS.findIndex((s) => s.key === sp.get("step"));
  const idx = asked >= 0 ? asked : furthest;
  const step = STEPS[idx];
  const pct = Math.round((Math.min(Math.max(t.setupStep - 1, 0), STEPS.length) / STEPS.length) * 100);

  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (dirtyRef.current) e.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, []);

  const move = (key: StepKey) => {
    const go = () => {
      dirtyRef.current = false;
      setSp({ step: key });
      window.scrollTo({ top: 0 });
    };
    if (dirtyRef.current) setLeaveTo(() => go);
    else go();
  };

  const next = async () => {
    const nextIdx = idx + 1;
    if (nextIdx >= STEPS.length) return;
    const go = async () => {
      setBusy(true);
      try {
        if (t.setupStep < nextIdx + 1) {
          await api.patch(`/tournaments/${t.id}`, { setupStep: nextIdx + 1 });
          await reload();
        }
      } catch (e) {
        toast(errMsg(e), "error");
      } finally {
        setBusy(false);
      }
      dirtyRef.current = false;
      setSp({ step: STEPS[nextIdx].key });
      window.scrollTo({ top: 0 });
    };
    if (dirtyRef.current) setLeaveTo(() => () => void go());
    else await go();
  };

  const props = { data, reload };
  return (
    <div>
      <div className="wizard-head">
        <div className="wizard-head__meta">
          <strong>Step {idx + 1} of {STEPS.length}: {step.label}</strong>
          <span className="muted text-small">{pct}% set up - every step saves automatically, so you can leave and continue later.</span>
        </div>
        <div className="progress" role="progressbar" aria-label="Setup progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}><span style={{ width: `${pct}%` }} /></div>
      </div>

      <ol className="steps" aria-label="Setup steps">
        {STEPS.map((s, i) => {
          const done = t.setupStep > i + 1 && i < STEPS.length - 1;
          return (
            <li key={s.key} className={`step${done ? " step--done" : ""}`}>
              <button type="button" aria-current={i === idx ? "step" : undefined} onClick={() => move(s.key)}>
                <span className="step__num" aria-hidden="true">{done ? <Icon name="check" /> : i + 1}</span>
                {s.label}
                {done && <span className="sr-only"> (done)</span>}
              </button>
            </li>
          );
        })}
      </ol>

      <p className="muted">{step.help}</p>

      <div>
        {step.key === "tournament" && <DetailsStep {...props} onDirty={onDirty} />}
        {step.key === "rules" && <RulesStep {...props} />}
        {step.key === "teams" && <TeamsStep {...props} onDirty={onDirty} />}
        {step.key === "fixtures" && <FixturesStep {...props} />}
        {step.key === "committee" && <CommitteeStep {...props} onDirty={onDirty} />}
        {step.key === "publish" && <PublishStep {...props} onPublished={() => setSp({ tab: "overview" })} />}
      </div>

      <div className="wizard-nav">
        {idx > 0 ? <button className="btn btn-secondary" onClick={() => move(STEPS[idx - 1].key)}>Back: {STEPS[idx - 1].label}</button> : <span />}
        {idx < STEPS.length - 1 && <button className="btn btn-primary" onClick={() => void next()} disabled={busy}>{busy ? "Saving..." : `Continue: ${STEPS[idx + 1].label}`}</button>}
      </div>

      <ConfirmDialog open={!!leaveTo} title="Leave without saving?" confirmLabel="Leave without saving" onCancel={() => setLeaveTo(null)} onConfirm={() => { const go = leaveTo; setLeaveTo(null); go?.(); }}>
        You have changes on this step that are not saved yet. Go back and press the Save button on the page to keep them.
      </ConfirmDialog>
    </div>
  );
}

/* ------------------------------------------------------------------ after publication */
function Tabbed({ data, reload }: { data: ManageData; reload: () => Promise<void> }) {
  const t = data.tournament;
  const [sp, setSp] = useSearchParams();
  const tabs = data.canManage ? MANAGE_TABS : STAFF_TABS;
  const asked = sp.get("tab");
  const active = (tabs.find((x) => x.key === asked)?.key ?? tabs[0].key) as TabKey;
  const props = { data, reload };
  return (
    <div>
      {t.status === "draft" && <Alert kind="info" title="Draft">This tournament has not been published yet. Only the organizer and committee can see it.</Alert>}
      {t.status === "archived" && <Alert kind="warning" title="Archived - read only">Nothing can be edited. Open the Lifecycle tab to restore it.</Alert>}
      {t.status === "deleted" && <Alert kind="error" title="Deleted - read only">This tournament is scheduled for permanent removal. Open the Lifecycle tab to restore it before the recovery window ends.</Alert>}
      <Tabs tabs={tabs} active={active} onChange={(k) => setSp({ tab: k })} label="Tournament sections" />
      <TabPanel id={active}>
        {active === "overview" && <MatchesPanel {...props} />}
        {active === "rules" && <RulesStep {...props} />}
        {active === "teams" && <TeamsStep {...props} />}
        {active === "fixtures" && <FixturesStep {...props} />}
        {active === "cases" && <CasesPanel {...props} />}
        {active === "lifecycle" && <LifecyclePanel {...props} />}
        {active === "audit" && <AuditPanel {...props} />}
      </TabPanel>
    </div>
  );
}
