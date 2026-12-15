import { useMemo, useState } from "react";
import { Alert, Field, Icon, SelectField, TextField } from "../ui";
import type { Tournament } from "../../lib/domain";
import { useReportDirty } from "./shared";

export interface DetailsValues {
  name: string;
  season: string;
  description: string;
  visibility: "public" | "private";
  startDate: string;
  endDate: string;
  location: string;
  venues: string[];
  timezone: string;
  logoUrl: string;
  bannerUrl: string;
}

export const TIMEZONES: { value: string; label: string }[] = [
  { value: "Asia/Kolkata", label: "India (Asia/Kolkata)" },
  { value: "Asia/Dubai", label: "Dubai (Asia/Dubai)" },
  { value: "Asia/Karachi", label: "Pakistan (Asia/Karachi)" },
  { value: "Asia/Dhaka", label: "Bangladesh (Asia/Dhaka)" },
  { value: "Asia/Colombo", label: "Sri Lanka (Asia/Colombo)" },
  { value: "Asia/Kathmandu", label: "Nepal (Asia/Kathmandu)" },
  { value: "Asia/Singapore", label: "Singapore (Asia/Singapore)" },
  { value: "Asia/Hong_Kong", label: "Hong Kong (Asia/Hong_Kong)" },
  { value: "Asia/Tokyo", label: "Japan (Asia/Tokyo)" },
  { value: "Australia/Perth", label: "Perth (Australia/Perth)" },
  { value: "Australia/Sydney", label: "Sydney (Australia/Sydney)" },
  { value: "Pacific/Auckland", label: "New Zealand (Pacific/Auckland)" },
  { value: "Africa/Nairobi", label: "East Africa (Africa/Nairobi)" },
  { value: "Africa/Johannesburg", label: "South Africa (Africa/Johannesburg)" },
  { value: "Europe/London", label: "United Kingdom (Europe/London)" },
  { value: "Europe/Dublin", label: "Ireland (Europe/Dublin)" },
  { value: "Europe/Paris", label: "Central Europe (Europe/Paris)" },
  { value: "America/Barbados", label: "West Indies (America/Barbados)" },
  { value: "America/New_York", label: "US Eastern (America/New_York)" },
  { value: "America/Chicago", label: "US Central (America/Chicago)" },
  { value: "America/Los_Angeles", label: "US Pacific (America/Los_Angeles)" },
  { value: "America/Toronto", label: "Toronto (America/Toronto)" },
  { value: "UTC", label: "UTC" },
];

export const emptyDetails = (): DetailsValues => ({
  name: "",
  season: String(new Date().getFullYear()),
  description: "",
  visibility: "public",
  startDate: "",
  endDate: "",
  location: "",
  venues: [],
  timezone: "Asia/Kolkata",
  logoUrl: "",
  bannerUrl: "",
});

export const detailsFrom = (t: Tournament): DetailsValues => ({
  name: t.name,
  season: t.season,
  description: t.description ?? "",
  visibility: t.visibility,
  startDate: (t.startDate ?? "").slice(0, 10),
  endDate: (t.endDate ?? "").slice(0, 10),
  location: t.location ?? "",
  venues: [...(t.venues ?? [])],
  timezone: t.timezone || "Asia/Kolkata",
  logoUrl: t.logoUrl ?? "",
  bannerUrl: t.bannerUrl ?? "",
});

type Errors = Partial<Record<keyof DetailsValues, string>>;

export function validateDetails(v: DetailsValues): Errors {
  const e: Errors = {};
  if (!v.name.trim()) e.name = "Give your tournament a name, for example Summer Cup.";
  else if (v.name.trim().length > 100) e.name = "Keep the name under 100 characters.";
  if (!v.season.trim()) e.season = "Add a season or edition, for example 2026 or Edition 3.";
  else if (v.season.trim().length > 40) e.season = "Keep the season under 40 characters.";
  if (!v.startDate) e.startDate = "Choose the first day of the tournament.";
  if (!v.endDate) e.endDate = "Choose the last day of the tournament.";
  if (v.startDate && v.endDate && v.endDate < v.startDate) e.endDate = "The last day cannot be before the first day.";
  if (v.description.length > 2000) e.description = "Keep the description under 2000 characters.";
  if (v.location.length > 120) e.location = "Keep the location under 120 characters.";
  if (v.logoUrl && !/^https:\/\//.test(v.logoUrl.trim())) e.logoUrl = "Use a link that starts with https://";
  if (v.bannerUrl && !/^https:\/\//.test(v.bannerUrl.trim())) e.bannerUrl = "Use a link that starts with https://";
  return e;
}

/** Plain object ready for POST /tournaments or PATCH { details }. */
export const detailsPayload = (v: DetailsValues) => ({
  name: v.name.trim(),
  season: v.season.trim(),
  description: v.description.trim(),
  visibility: v.visibility,
  startDate: v.startDate,
  endDate: v.endDate,
  location: v.location.trim(),
  venues: v.venues,
  timezone: v.timezone,
  logoUrl: v.logoUrl.trim(),
  bannerUrl: v.bannerUrl.trim(),
});

interface Props {
  initial: DetailsValues;
  submitLabel: string;
  busy?: boolean;
  disabled?: boolean;
  error?: string | null;
  onSubmit: (v: DetailsValues) => void;
  onDirty?: (dirty: boolean) => void;
}

export default function DetailsForm({ initial, submitLabel, busy, disabled, error, onSubmit, onDirty }: Props) {
  const [v, setV] = useState<DetailsValues>(initial);
  const [touched, setTouched] = useState<Partial<Record<keyof DetailsValues, boolean>>>({});
  const [submitted, setSubmitted] = useState(false);
  const [newVenue, setNewVenue] = useState("");
  const [venueError, setVenueError] = useState<string | null>(null);
  const errors = useMemo(() => validateDetails(v), [v]);
  const dirty = useMemo(() => JSON.stringify(v) !== JSON.stringify(initial), [v, initial]);
  useReportDirty(dirty, onDirty);

  const set = <K extends keyof DetailsValues>(k: K, val: DetailsValues[K]) => setV((x) => ({ ...x, [k]: val }));
  const err = (k: keyof DetailsValues) => (touched[k] || submitted ? errors[k] ?? null : null);
  const blur = (k: keyof DetailsValues) => ({ onBlur: () => setTouched((t) => ({ ...t, [k]: true })) });

  const tzOptions = TIMEZONES.some((z) => z.value === v.timezone) ? TIMEZONES : [{ value: v.timezone, label: v.timezone }, ...TIMEZONES];

  const addVenue = () => {
    const name = newVenue.trim();
    if (!name) return setVenueError("Type the name of a ground first, for example Main Oval.");
    if (name.length > 80) return setVenueError("Keep the venue name under 80 characters.");
    if (v.venues.some((x) => x.toLowerCase() === name.toLowerCase())) return setVenueError("That venue is already in the list.");
    if (v.venues.length >= 20) return setVenueError("You can add up to 20 venues.");
    set("venues", [...v.venues, name]);
    setNewVenue("");
    setVenueError(null);
  };

  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        setSubmitted(true);
        if (Object.keys(errors).length) {
          const first = document.querySelector<HTMLElement>(".has-error input, .has-error select, .has-error textarea");
          first?.focus();
          return;
        }
        onSubmit(v);
      }}
    >
      <fieldset disabled={disabled || busy}>
        <legend>The basics</legend>
        {error && <Alert kind="error" title="Could not save">{error}</Alert>}
        <TextField label="Tournament name" value={v.name} onChange={(x) => set("name", x)} error={err("name")} hint="This is the title people see, for example Summer Cup." maxLength={100} required {...blur("name")} />
        <TextField label="Season or edition" value={v.season} onChange={(x) => set("season", x)} error={err("season")} hint="For example 2026, or Edition 3." maxLength={40} required {...blur("season")} />
        <Field label="Description (optional)" error={err("description")} hint="A short welcome for players and spectators.">
          {(id, d) => <textarea id={id} rows={3} value={v.description} maxLength={2000} onChange={(e) => set("description", e.target.value)} aria-describedby={d} aria-invalid={!!err("description")} {...blur("description")} />}
        </Field>
        <SelectField
          label="Who can see it?"
          value={v.visibility}
          onChange={(x) => set("visibility", x === "private" ? "private" : "public")}
          options={[
            { value: "public", label: "Public - anyone with the link can follow it" },
            { value: "private", label: "Private - hidden from the public list" },
          ]}
          hint="Private tournaments are not listed on the home page. Nothing is shown publicly until you publish."
        />
      </fieldset>

      <fieldset disabled={disabled || busy}>
        <legend>When and where</legend>
        <div className="field-row">
          <TextField label="First day" type="date" value={v.startDate} onChange={(x) => set("startDate", x)} error={err("startDate")} required {...blur("startDate")} />
          <TextField label="Last day" type="date" value={v.endDate} onChange={(x) => set("endDate", x)} error={err("endDate")} min={v.startDate || undefined} required {...blur("endDate")} />
        </div>
        <TextField label="Location (optional)" value={v.location} onChange={(x) => set("location", x)} error={err("location")} hint="Town or ground complex, for example Riverside Sports Park." maxLength={120} {...blur("location")} />
        <SelectField label="Time zone" value={v.timezone} onChange={(x) => set("timezone", x)} options={tzOptions} hint="Match times are shown to everyone in this time zone." />

        <div className="field">
          <span id="venues-label" style={{ display: "block", fontSize: "var(--font-size-body-small)", fontWeight: "var(--font-weight-semibold)", marginBottom: "var(--space-xs)" }}>Venues (grounds)</span>
          {v.venues.length > 0 ? (
            <ul className="chips" aria-labelledby="venues-label">
              {v.venues.map((name) => (
                <li className="chip" key={name}>
                  {name}
                  <button type="button" aria-label={`Remove venue ${name}`} onClick={() => set("venues", v.venues.filter((x) => x !== name))}>
                    <Icon name="x" />
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="hint" style={{ marginTop: 0 }}>No venues yet. Add the grounds you will use, for example Main Oval. You can choose one for each fixture later.</p>
          )}
          <div className="add-row">
            <Field label="Add a venue" error={venueError}>
              {(id, d) => (
                <input
                  id={id}
                  value={newVenue}
                  maxLength={80}
                  aria-describedby={d}
                  aria-invalid={!!venueError}
                  onChange={(e) => { setNewVenue(e.target.value); setVenueError(null); }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      addVenue();
                    }
                  }}
                />
              )}
            </Field>
            <button type="button" className="btn btn-secondary" onClick={addVenue}>
              <Icon name="plus" />
              Add venue
            </button>
          </div>
        </div>
      </fieldset>

      <details className="how" style={{ marginBottom: "var(--space-md)" }}>
        <summary>Advanced: logo and banner images</summary>
        <div className="stack">
          <TextField label="Logo link (optional)" type="url" value={v.logoUrl} onChange={(x) => set("logoUrl", x)} error={err("logoUrl")} hint="A link to an image, starting with https://" disabled={disabled || busy} {...blur("logoUrl")} />
          <TextField label="Banner link (optional)" type="url" value={v.bannerUrl} onChange={(x) => set("bannerUrl", x)} error={err("bannerUrl")} hint="A wide image shown at the top of the public page. Starts with https://" disabled={disabled || busy} {...blur("bannerUrl")} />
        </div>
      </details>

      {submitted && Object.keys(errors).length > 0 && <Alert kind="error" title="Please fix the highlighted fields">Each field shows what to change.</Alert>}
      <button className="btn btn-primary" disabled={disabled || busy}>{busy ? "Saving..." : submitLabel}</button>
    </form>
  );
}
