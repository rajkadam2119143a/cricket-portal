import { useEffect, useId, useState, type ReactNode } from "react";
import { Field, Icon } from "../ui";
import { summarizeRuleset, type DecisionCatalogEntry, type Ruleset } from "../../lib/engine/rules";
import { CASE_TYPE_LABEL, describeEffect } from "./ruleText";
import "../../styles/rules.css";

/* ---------- Number input that lets people clear and retype ---------- */
export function NumField({ label, hint, value, onChange, min, max, step = 1, whole = true, disabled }: { label: string; hint?: ReactNode; value: number; onChange: (n: number) => void; min?: number; max?: number; step?: number; whole?: boolean; disabled?: boolean }) {
  const [text, setText] = useState(String(value));
  useEffect(() => {
    if (Number(text) !== value || text.trim() === "") setText(String(value));
    // Only follow outside changes (reset, saved draft); typing is handled below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  const n = Number(text);
  let error: string | null = null;
  if (text.trim() === "" || !Number.isFinite(n)) error = "Enter a number.";
  else if (whole && !Number.isInteger(n)) error = "Use a whole number.";
  else if (min !== undefined && n < min) error = `Use ${min} or more.`;
  else if (max !== undefined && n > max) error = `Use ${max} or less.`;
  const range = min !== undefined && max !== undefined ? ` (${min} to ${max})` : "";
  return (
    <Field label={label} hint={hint ? <>{hint}{range}</> : range.trim() || undefined} error={error}>
      {(id, d) => (
        <input
          id={id}
          type="number"
          inputMode={whole ? "numeric" : "decimal"}
          value={text}
          min={min}
          max={max}
          step={step}
          disabled={disabled}
          aria-describedby={d}
          aria-invalid={!!error}
          onChange={(e) => {
            setText(e.target.value);
            const v = Number(e.target.value);
            if (e.target.value.trim() !== "" && Number.isFinite(v)) onChange(v);
          }}
          onBlur={() => {
            if (error) setText(String(value));
          }}
        />
      )}
    </Field>
  );
}

/* ---------- "No limit / automatic" switch + number ---------- */
export function OptionalNumField({ label, hint, value, onChange, min, max, offLabel, onDefault }: { label: string; hint?: ReactNode; value: number | null; onChange: (n: number | null) => void; min?: number; max?: number; offLabel: string; onDefault: number }) {
  const id = useId();
  return (
    <div className="field rules-optional" role="group" aria-labelledby={`${id}-t`}>
      <div className="rules-optional__title" id={`${id}-t`}>{label}</div>
      <label className="check">
        <input type="checkbox" checked={value === null} onChange={(e) => onChange(e.target.checked ? null : onDefault)} />
        <span>{offLabel}</span>
      </label>
      {value !== null && <NumField label="Number" value={value} onChange={onChange} min={min} max={max} />}
      {hint && <div className="hint">{hint}</div>}
    </div>
  );
}

/* ---------- Single yes/no switch with a one-line hint ---------- */
export function ToggleField({ label, hint, checked, onChange, disabled }: { label: string; hint?: ReactNode; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <div className="field">
      <label className="check">
        <input type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
        <span>
          {label}
          {hint && <span className="hint rules-checks__note">{hint}</span>}
        </span>
      </label>
    </div>
  );
}

/* ---------- A group of tick boxes bound to an array ---------- */
export interface ChoiceOption<T extends string | number> {
  value: T;
  label: string;
  disabled?: boolean;
  note?: string;
}
export function CheckGroup<T extends string | number>({ legend, hint, options, value, onChange }: { legend: string; hint?: ReactNode; options: ChoiceOption<T>[]; value: T[]; onChange: (next: T[]) => void }) {
  const hid = useId();
  return (
    <fieldset className="rules-checks" aria-describedby={hint ? hid : undefined}>
      <legend>{legend}</legend>
      {hint && <div className="hint" id={hid}>{hint}</div>}
      <div className="rules-checks__list">
        {options.map((o) => {
          const on = value.includes(o.value);
          return (
            <label key={String(o.value)} className="check rules-checks__item">
              <input
                type="checkbox"
                checked={on}
                disabled={o.disabled}
                onChange={(e) => {
                  const set = new Set(value);
                  if (e.target.checked) set.add(o.value);
                  else set.delete(o.value);
                  onChange(options.filter((x) => set.has(x.value)).map((x) => x.value));
                }}
              />
              <span>
                {o.label}
                {o.note && <span className="hint rules-checks__note">{o.note}</span>}
              </span>
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}

/* ---------- Open / close section (button + region, keyboard friendly) ---------- */
export function Disclosure({ id, title, hint, open, onToggle, problems = 0, level = 3, children }: { id: string; title: string; hint?: string; open: boolean; onToggle: () => void; problems?: number; level?: 2 | 3; children: ReactNode }) {
  const Head = level === 2 ? "h2" : "h3";
  return (
    <section className={`rules-group${open ? " rules-group--open" : ""}`} id={id}>
      <Head className="rules-group__title">
        <button type="button" className="rules-group__btn" aria-expanded={open} aria-controls={`${id}-body`} onClick={onToggle}>
          <span className="rules-group__text">
            <span>{title}</span>
            {hint && <span className="hint rules-group__hint">{hint}</span>}
          </span>
          {problems > 0 && (
            <span className="tag tag--danger">
              <Icon name="alert" />
              {problems} to fix
            </span>
          )}
          <span className="rules-group__chev" aria-hidden="true"><Icon name="chevron" /></span>
        </button>
      </Head>
      {open && <div className="rules-group__body" id={`${id}-body`}>{children}</div>}
    </section>
  );
}

/* ---------- Plain-language summary of a ruleset ---------- */
export function RulesSummary({ ruleset }: { ruleset: Ruleset }) {
  const sections = summarizeRuleset(ruleset);
  return (
    <div className="grid grid-2 rules-summary">
      {sections.map((s) => (
        <section key={s.title} className="rules-summary__item">
          <h4>{s.title}</h4>
          <ul>
            {s.items.map((i) => (
              <li key={i}>{i}</li>
            ))}
          </ul>
        </section>
      ))}
      {ruleset.customRules.length > 0 && (
        <section className="rules-summary__item">
          <h4>Custom rules</h4>
          <ul>
            {ruleset.customRules.map((c) => (
              <li key={c.id}>
                <strong>{c.label}</strong>
                {c.selectedValue ? `: ${c.selectedValue}` : ""} ({c.scope}).{c.description ? ` ${c.description}` : ""}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

/* ---------- Which cases the committee may decide, and with which outcomes ---------- */
export function CatalogViewer({ catalog, maxAdjustment }: { catalog: DecisionCatalogEntry[]; maxAdjustment: number }) {
  return (
    <div className="stack-sm rules-catalog">
      {catalog.map((e) => (
        <details key={e.caseType} className="how">
          <summary>{e.label || CASE_TYPE_LABEL[e.caseType]}</summary>
          <p className="text-small text-muted">Rule reference: {e.ruleRef}. The committee can only choose one of these outcomes.</p>
          <ul className="list-plain">
            {e.outcomes.map((o) => (
              <li key={o.id} className="rules-catalog__outcome">
                <strong>{o.label}</strong>
                <div className="text-small text-muted">
                  {describeEffect(o.effect, maxAdjustment)}
                  {o.needsTeam ? " Names one of the two teams." : ""}
                </div>
              </li>
            ))}
          </ul>
        </details>
      ))}
    </div>
  );
}
