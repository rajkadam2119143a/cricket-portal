import { createContext, useCallback, useContext, useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import type { FixtureStatus } from "../lib/domain";
import { STATUS_TEXT } from "../lib/format";

/* ---------- Icons (inline SVG, currentColor; always paired with a text label) ---------- */
const PATHS: Record<string, string> = {
  check: "M20 6 9 17l-5-5",
  alert: "M12 9v4m0 4h.01M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z",
  clock: "M12 6v6l4 2M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20z",
  undo: "M9 14 4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3",
  live: "M12 12m-3 0a3 3 0 1 0 6 0 3 3 0 1 0-6 0M5 5a10 10 0 0 0 0 14M19 5a10 10 0 0 1 0 14",
  user: "M20 21a8 8 0 0 0-16 0M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z",
  trophy: "M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0V4zM17 5h3v2a3 3 0 0 1-3 3M7 5H4v2a3 3 0 0 0 3 3",
  link: "M10 13a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-1 1M14 11a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l1-1",
  plus: "M12 5v14M5 12h14",
  wicket: "M6 3v18M12 3v18M18 3v18M4 7h4M10 7h4M16 7h4",
  ball: "M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM4 8c5 1 11 1 16 0M4 16c5-1 11-1 16 0",
  info: "M12 16v-4m0-4h.01M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20z",
  x: "M18 6 6 18M6 6l12 12",
  download: "M12 3v12m0 0-4-4m4 4 4-4M4 21h16",
  lock: "M6 11V8a6 6 0 0 1 12 0v3M5 11h14v10H5z",
  list: "M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01",
  chevron: "m9 18 6-6-6-6",
};
export function Icon({ name, large }: { name: keyof typeof PATHS | string; large?: boolean }) {
  return (
    <svg className={`icon${large ? " icon--lg" : ""}`} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d={PATHS[name] ?? PATHS.info} />
    </svg>
  );
}

/* ---------- Page scaffolding ---------- */
export function PageHead({ title, subtitle, actions }: { title: ReactNode; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="page-head">
      <div className="page-head__text">
        <h1>{title}</h1>
        {subtitle && <p>{subtitle}</p>}
      </div>
      {actions && <div className="page-head__actions">{actions}</div>}
    </div>
  );
}

export function Card({ title, children, tint, actions, flat }: { title?: ReactNode; children: ReactNode; tint?: boolean; actions?: ReactNode; flat?: boolean }) {
  return (
    <section className={`card${tint ? " card--tint" : ""}${flat ? " card--flat" : ""}`}>
      {(title || actions) && (
        <div className="cluster cluster--between" style={{ marginBottom: "var(--space-sm)" }}>
          {title && <h3 className="card__title" style={{ margin: 0 }}>{title}</h3>}
          {actions}
        </div>
      )}
      {children}
    </section>
  );
}

export function Alert({ kind = "info", title, children }: { kind?: "info" | "success" | "warning" | "error"; title?: ReactNode; children?: ReactNode }) {
  return (
    <div className={`alert alert-${kind}`} role={kind === "error" || kind === "warning" ? "alert" : "status"}>
      {title && <strong>{title}</strong>}
      {children}
    </div>
  );
}

export function Loading({ label = "Loading..." }: { label?: string }) {
  return (
    <div className="loading" role="status">
      <span className="spinner" aria-hidden="true" /> {label}
    </div>
  );
}

export function ErrorState({ message, retry }: { message: string; retry?: () => void }) {
  return (
    <Alert kind="error" title="That did not load">
      <p style={{ margin: 0 }}>{message}</p>
      {retry && (
        <button className="btn btn-secondary btn-sm" style={{ marginTop: "var(--space-sm)" }} onClick={retry}>
          Try again
        </button>
      )}
    </Alert>
  );
}

export function Empty({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="empty">
      <h3>{title}</h3>
      {children && <p>{children}</p>}
      {action}
    </div>
  );
}

/** Wrap async states so pages stay short. */
export function Async<T>({ state, children }: { state: { data: T | null; error: string | null; loading: boolean; reload: () => void }; children: (d: T) => ReactNode }) {
  if (state.loading && !state.data) return <Loading />;
  if (state.error && !state.data) return <ErrorState message={state.error} retry={state.reload} />;
  if (!state.data) return null;
  return <>{children(state.data)}</>;
}

/* ---------- Status ---------- */
export function StatusTag({ status }: { status: FixtureStatus | string }) {
  const label = STATUS_TEXT[status as FixtureStatus] ?? status.replaceAll("_", " ");
  const cls = status === "live" ? "tag--live" : status === "completed" || status === "abandoned" ? "tag--done" : status === "result_pending" || status === "postponed" ? "tag--warn" : status === "cancelled" ? "tag--danger" : "";
  const icon = status === "live" ? "live" : status === "completed" ? "check" : status === "result_pending" || status === "postponed" ? "clock" : status === "cancelled" ? "x" : "clock";
  return (
    <span className={`tag ${cls}`}>
      <Icon name={icon} />
      {label}
    </span>
  );
}

export function SaveState({ state, detail }: { state: "saved" | "pending" | "error" | "idle"; detail?: string }) {
  if (state === "idle") return null;
  const text = state === "saved" ? "Saved" : state === "pending" ? "Saving..." : "Not saved";
  return (
    <span className={`save-state save-state--${state}`} role="status" aria-live="polite">
      <Icon name={state === "saved" ? "check" : state === "pending" ? "clock" : "alert"} />
      {text}
      {detail ? ` - ${detail}` : ""}
    </span>
  );
}

/* ---------- Tabs ---------- */
export function Tabs<K extends string>({ tabs, active, onChange, label }: { tabs: { key: K; label: string }[]; active: K; onChange: (k: K) => void; label: string }) {
  const refs = useRef<Record<string, HTMLButtonElement | null>>({});
  const onKey = (e: React.KeyboardEvent, i: number) => {
    if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
    const n = (i + (e.key === "ArrowRight" ? 1 : -1) + tabs.length) % tabs.length;
    onChange(tabs[n].key);
    refs.current[tabs[n].key]?.focus();
  };
  return (
    <div className="tabs" role="tablist" aria-label={label}>
      {tabs.map((t, i) => (
        <button key={t.key} ref={(el) => { refs.current[t.key] = el; }} role="tab" id={`tab-${t.key}`} aria-selected={active === t.key} aria-controls={`panel-${t.key}`} tabIndex={active === t.key ? 0 : -1} className="tab" onClick={() => onChange(t.key)} onKeyDown={(e) => onKey(e, i)}>
          {t.label}
        </button>
      ))}
    </div>
  );
}
export const TabPanel = ({ id, children }: { id: string; children: ReactNode }) => (
  <div role="tabpanel" id={`panel-${id}`} aria-labelledby={`tab-${id}`}>
    {children}
  </div>
);

/* ---------- Forms ---------- */
export function Field({ label, hint, error, children }: { label: string; hint?: ReactNode; error?: string | null; children: (id: string, describedBy: string | undefined) => ReactNode }) {
  const id = useId();
  const hid = hint || error ? `${id}-d` : undefined;
  return (
    <div className={`field${error ? " has-error" : ""}`}>
      <label htmlFor={id}>{label}</label>
      {children(id, hid)}
      {hint && !error && <div className="hint" id={hid}>{hint}</div>}
      {error && <div className="field-error" id={hid} role="alert">{error}</div>}
    </div>
  );
}
export function TextField({ label, value, onChange, hint, error, type = "text", ...rest }: { label: string; value: string; onChange: (v: string) => void; hint?: ReactNode; error?: string | null; type?: string } & Omit<React.InputHTMLAttributes<HTMLInputElement>, "onChange" | "value" | "type">) {
  return (
    <Field label={label} hint={hint} error={error}>
      {(id, d) => <input id={id} type={type} value={value} onChange={(e) => onChange(e.target.value)} aria-describedby={d} aria-invalid={!!error} {...rest} />}
    </Field>
  );
}
export function SelectField({ label, value, onChange, options, hint, error, placeholder }: { label: string; value: string; onChange: (v: string) => void; options: { value: string; label: string }[]; hint?: ReactNode; error?: string | null; placeholder?: string }) {
  return (
    <Field label={label} hint={hint} error={error}>
      {(id, d) => (
        <select id={id} value={value} onChange={(e) => onChange(e.target.value)} aria-describedby={d}>
          {placeholder !== undefined && <option value="">{placeholder}</option>}
          {options.map((o) => (
            <option key={o.value} value={o.value}>{o.label}</option>
          ))}
        </select>
      )}
    </Field>
  );
}
export function Check({ label, checked, onChange, hint }: { label: ReactNode; checked: boolean; onChange: (v: boolean) => void; hint?: ReactNode }) {
  return (
    <div className="field">
      <label className="check">
        <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
        <span>{label}{hint && <span className="hint" style={{ display: "block" }}>{hint}</span>}</span>
      </label>
    </div>
  );
}

/* ---------- Disclosure: plain-language "How was this calculated?" ---------- */
export function How({ summary = "How was this calculated?", children }: { summary?: string; children: ReactNode }) {
  return (
    <details className="how">
      <summary>{summary}</summary>
      <div className="text-small">{children}</div>
    </details>
  );
}

/* ---------- Dialog (focus managed, Esc to close) ---------- */
export function Dialog({ open, title, onClose, children, actions }: { open: boolean; title: string; onClose: () => void; children: ReactNode; actions?: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const prev = useRef<Element | null>(null);
  // Keep the latest onClose in a ref so a parent re-render with a new callback identity
  // does not re-run the effect (which would steal focus back to the first control).
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    if (!open) return;
    prev.current = document.activeElement;
    const el = ref.current;
    el?.querySelector<HTMLElement>("input, select, textarea, button")?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeRef.current();
      if (e.key === "Tab" && el) {
        const f = [...el.querySelectorAll<HTMLElement>("a[href], button:not(:disabled), input:not(:disabled), select, textarea")];
        if (!f.length) return;
        const first = f[0];
        const last = f[f.length - 1];
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      (prev.current as HTMLElement | null)?.focus?.();
    };
  }, [open]);
  if (!open) return null;
  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal dialog" role="dialog" aria-modal="true" aria-label={title} ref={ref}>
        <h2>{title}</h2>
        {children}
        {actions && <div className="dialog__actions">{actions}</div>}
      </div>
    </div>
  );
}

/** For consequential actions only (publish, finalize, archive, delete, correct an older ball). */
export function ConfirmDialog({ open, title, children, confirmLabel, destructive, busy, onConfirm, onCancel, requireText, reasonLabel }: { open: boolean; title: string; children: ReactNode; confirmLabel: string; destructive?: boolean; busy?: boolean; onConfirm: (reason: string) => void; onCancel: () => void; requireText?: string; reasonLabel?: string }) {
  const [typed, setTyped] = useState("");
  const [reason, setReason] = useState("");
  useEffect(() => {
    if (!open) { setTyped(""); setReason(""); }
  }, [open]);
  const blocked = (requireText && typed.trim().toLowerCase() !== requireText.trim().toLowerCase()) || (reasonLabel && reason.trim().length < 3) || busy;
  return (
    <Dialog open={open} title={title} onClose={onCancel} actions={
      <>
        <button className="btn btn-secondary" onClick={onCancel} disabled={busy}>Cancel</button>
        <button className={`btn ${destructive ? "btn-destructive" : "btn-primary"}`} onClick={() => onConfirm(reason.trim())} disabled={!!blocked}>{busy ? "Working..." : confirmLabel}</button>
      </>
    }>
      <div className="stack">
        <div>{children}</div>
        {reasonLabel && <TextField label={reasonLabel} value={reason} onChange={setReason} maxLength={200} />}
        {requireText && <TextField label={`Type "${requireText}" to confirm`} value={typed} onChange={setTyped} autoComplete="off" />}
      </div>
    </Dialog>
  );
}

/* ---------- Toasts ---------- */
interface Toast { id: number; kind: "info" | "success" | "error"; text: string }
const ToastCtx = createContext<{ show: (text: string, kind?: Toast["kind"]) => void } | null>(null);
export function ToastProvider({ children }: { children: ReactNode }) {
  const [list, setList] = useState<Toast[]>([]);
  const show = useCallback((text: string, kind: Toast["kind"] = "info") => {
    const id = Date.now() + Math.random();
    setList((l) => [...l.slice(-2), { id, kind, text }]);
    setTimeout(() => setList((l) => l.filter((t) => t.id !== id)), kind === "error" ? 9000 : 4500);
  }, []);
  const v = useMemo(() => ({ show }), [show]);
  return (
    <ToastCtx.Provider value={v}>
      {children}
      <div className="toasts" aria-live="polite" aria-atomic="false">
        {list.map((t) => (
          <div key={t.id} className={`toast toast--${t.kind}`} role={t.kind === "error" ? "alert" : "status"}>{t.text}</div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}
export const useToast = () => {
  const c = useContext(ToastCtx);
  if (!c) throw new Error("useToast outside ToastProvider");
  return c.show;
};

/* ---------- Copy link ---------- */
export function CopyLink({ url, label = "Copy link" }: { url: string; label?: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      className="btn btn-secondary btn-sm"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(url);
          setDone(true);
          setTimeout(() => setDone(false), 2500);
        } catch {
          window.prompt("Copy this link", url);
        }
      }}
    >
      <Icon name={done ? "check" : "link"} />
      {done ? "Link copied" : label}
    </button>
  );
}

/* ---------- Team badge (colour swatch + text, never colour alone) ---------- */
export function TeamName({ team, short }: { team: { name: string; shortCode: string; color?: string } | null | undefined; short?: boolean }) {
  if (!team) return <>-</>;
  return (
    <span>
      {team.color && <span className="badge-swatch" style={{ background: team.color }} aria-hidden="true" />}
      {short ? team.shortCode : team.name}
    </span>
  );
}
