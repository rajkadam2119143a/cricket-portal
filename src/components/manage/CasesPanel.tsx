import { useMemo, useState } from "react";
import { Alert, Async, Empty, Icon } from "../ui";
import { api } from "../../lib/api";
import { useAuth } from "../../lib/auth";
import { useLoad } from "../../hooks/useLoad";
import type { DecisionCase } from "../../lib/domain";
import type { PanelProps } from "../../lib/manageTypes";
import CaseCard, { isOpenCase } from "./CaseCard";
import CaseForm from "./CaseForm";
import "../../styles/rules.css";

type Filter = "open" | "decided" | "all";

export default function CasesPanel({ data, reload }: PanelProps) {
  const t = data.tournament;
  const { user } = useAuth();
  const state = useLoad(async () => (await api.get<{ cases: DecisionCase[] }>(`/tournaments/${t.id}/cases`)).cases, [t.id]);
  const [filter, setFilter] = useState<Filter | null>(null);
  const [showForm, setShowForm] = useState(false);
  const locked = t.status === "archived" || t.status === "deleted";
  const isMember = !!user && t.committee.members.some((m) => m.userId === user.id);
  const canOpen = (data.canManage || isMember) && !locked;

  // The newest approved version that is already in force decides what cases are allowed.
  const active = useMemo(() => t.rulebook.versions.find((v) => v.version === data.activeVersion) ?? null, [t.rulebook.versions, data.activeVersion]);

  const refresh = async () => {
    await Promise.all([state.reload(), reload()]);
  };

  return (
    <div className="stack-lg rules">
      <Alert kind="info" title={<><Icon name="info" /> How committee cases work</>}>
        A case is a dispute, an interrupted match or a protest. The committee can only choose from the outcomes the approved rulebook permits. When a decision is approved, the result, standings and awards are recalculated automatically. While a case is open, tables that depend on that match are shown as provisional.
      </Alert>

      <Async state={state}>
        {(cases) => {
          const sorted = [...cases].sort((a, b) => b.proposedAt.localeCompare(a.proposedAt));
          const openCount = sorted.filter(isOpenCase).length;
          const view: Filter = filter ?? (openCount ? "open" : "all");
          const shown = sorted.filter((c) => (view === "all" ? true : view === "open" ? isOpenCase(c) : !isOpenCase(c)));
          return (
            <>
              <div className="cluster cluster--between">
                <div className="seg rules-filter" role="group" aria-label="Show cases">
                  <button type="button" aria-pressed={view === "open"} onClick={() => setFilter("open")}>Open ({openCount})</button>
                  <button type="button" aria-pressed={view === "decided"} onClick={() => setFilter("decided")}>Decided ({sorted.length - openCount})</button>
                  <button type="button" aria-pressed={view === "all"} onClick={() => setFilter("all")}>All ({sorted.length})</button>
                </div>
                {canOpen && !showForm && (
                  <button type="button" className="btn btn-primary" onClick={() => setShowForm(true)}>
                    <Icon name="plus" />
                    Open a case
                  </button>
                )}
              </div>

              {showForm && canOpen && (
                <CaseForm
                  data={data}
                  rules={active?.ruleset ?? null}
                  rulesVersion={active?.version ?? null}
                  onCancel={() => setShowForm(false)}
                  onOpened={async () => {
                    setShowForm(false);
                    setFilter("open");
                    await refresh();
                  }}
                />
              )}

              {shown.length === 0 ? (
                <Empty title={sorted.length ? "No cases in this view" : "No committee cases yet"}>
                  {sorted.length
                    ? "Try another filter to see the rest."
                    : "Cases appear here when a match needs a ruling, for example a protest, a tied match the rules send to the committee, or an abandoned match."}
                </Empty>
              ) : (
                <ul className="list-plain rules-cases">
                  {shown.map((c) => {
                    const version = t.rulebook.versions.find((v) => v.version === c.ruleVersion);
                    return (
                      <li key={c.id}>
                        <CaseCard c={c} data={data} userId={user?.id} canManage={data.canManage} appealsAllowed={!!(version ?? active)?.ruleset.appealsEnabled} onChanged={refresh} />
                      </li>
                    );
                  })}
                </ul>
              )}
            </>
          );
        }}
      </Async>
    </div>
  );
}
