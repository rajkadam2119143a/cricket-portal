import { useState } from "react";
import AssignDialog from "../components/manage/AssignDialog";
import { Alert, Async, Card, Check, Dialog, Empty, Icon, PageHead, SelectField, TextField, useToast } from "../components/ui";
import { useLoad } from "../hooks/useLoad";
import { api, errMsg } from "../lib/api";
import { ROLE_LABEL, useAuth } from "../lib/auth";
import type { Role } from "../lib/domain";
import type { DirectoryUser } from "../lib/manageTypes";
import "../styles/manage.css";

const ALL_ROLES: Role[] = ["admin", "organizer", "scorekeeper", "committee", "captain"];
const ORGANIZER_ROLES: Role[] = ["scorekeeper", "committee", "captain"];
const ROLE_HELP: Record<Role, string> = {
  admin: "Full access, including organizers and every tournament.",
  organizer: "Creates and runs tournaments.",
  scorekeeper: "Scores matches ball by ball.",
  committee: "Votes on rules and special match cases.",
  captain: "Sees their own team's fixtures and results.",
};

/** 14 characters from an unambiguous alphabet (no 0/O, 1/l/I), using the browser's secure random source. */
function generatePassword(): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";
  const buf = new Uint32Array(14);
  crypto.getRandomValues(buf);
  return Array.from(buf, (n) => chars[n % chars.length]).join("");
}

export default function PeoplePage() {
  const { user } = useAuth();
  const state = useLoad(() => api.get<{ users: DirectoryUser[] }>("/users"), []);
  const isAdmin = user?.role === "admin";
  return (
    <div>
      <PageHead title="People" subtitle="Everyone who can sign in: organizers, scorekeepers, committee members and captains. Spectators do not need an account." />
      <Async state={state}>
        {(d) => <People users={d.users} isAdmin={isAdmin} meId={user?.id ?? ""} reload={state.reload} />}
      </Async>
    </div>
  );
}

function People({ users, isAdmin, meId, reload }: { users: DirectoryUser[]; isAdmin: boolean; meId: string; reload: () => Promise<void> }) {
  const [editing, setEditing] = useState<DirectoryUser | null>(null);
  const [assigning, setAssigning] = useState<DirectoryUser | null>(null);
  const [filter, setFilter] = useState("all");
  const shown = users.filter((u) => filter === "all" || u.role === filter);
  return (
    <div className="stack-lg">
      <AddUser isAdmin={isAdmin} reload={reload} />
      <Card
        title={`All people (${users.length})`}
        actions={
          <div style={{ minWidth: "calc(var(--space-xxxl) * 3)" }}>
            <SelectField label="Show" value={filter} onChange={setFilter} options={[{ value: "all", label: "Everyone" }, ...ALL_ROLES.map((r) => ({ value: r, label: ROLE_LABEL[r] }))]} />
          </div>
        }
      >
        <p className="hint" style={{ marginTop: 0 }}>Scorekeepers are assigned to matches, captains to teams, committee members to a tournament - use Assign on a row.</p>
        {shown.length === 0 ? (
          <Empty title="No one here yet">Add a scorekeeper, committee member or captain with the form above.</Empty>
        ) : (
          <div className="table-wrap">
            <table className="stackable">
              <thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Status</th><th><span className="sr-only">Actions</span></th></tr></thead>
              <tbody>
                {shown.map((u) => (
                  <tr key={u.id}>
                    <td data-label="Name" className="cell-title">{u.name}{u.id === meId ? " (you)" : ""}</td>
                    <td data-label="Email">{u.email}</td>
                    <td data-label="Role">{ROLE_LABEL[u.role]}</td>
                    <td data-label="Status">{u.disabled ? <span className="tag tag--done"><Icon name="lock" />Disabled</span> : <span className="tag tag--ok"><Icon name="check" />Active</span>}</td>
                    <td data-label="Actions">
                      <div className="row-actions">
                        {u.role !== "admin" && !u.disabled && <button className="btn btn-secondary btn-sm" onClick={() => setAssigning(u)} aria-label={`Assign ${u.name} to a tournament`}>Assign to a tournament</button>}
                        {isAdmin && <button className="btn btn-secondary btn-sm" onClick={() => setEditing(u)} aria-label={`Edit ${u.name}`}>Edit</button>}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      {assigning && <AssignDialog person={assigning} people={users} onClose={() => setAssigning(null)} />}
      {editing && <EditUser user={editing} self={editing.id === meId} onClose={() => setEditing(null)} onDone={async () => { setEditing(null); await reload(); }} />}
    </div>
  );
}

function TempPassword({ value, label = "Temporary password" }: { value: string; label?: string }) {
  const [done, setDone] = useState(false);
  return (
    <div role="status">
      <div className="temp-password">
        <span className="text-small">{label}:</span>
        <code>{value}</code>
        <button type="button" className="btn btn-secondary btn-sm" onClick={async () => { try { await navigator.clipboard.writeText(value); setDone(true); setTimeout(() => setDone(false), 2500); } catch { window.prompt("Copy this password", value); } }}>
          <Icon name={done ? "check" : "link"} />{done ? "Copied" : "Copy"}
        </button>
      </div>
      <p className="hint">Shown only once. Share it securely, for example in person or through a password manager, never in a group chat. Ask them to change it from the Account page after signing in.</p>
    </div>
  );
}

function AddUser({ isAdmin, reload }: { isAdmin: boolean; reload: () => Promise<void> }) {
  const toast = useToast();
  const roles = isAdmin ? ALL_ROLES : ORGANIZER_ROLES;
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<Role>("scorekeeper");
  const [password, setPassword] = useState("");
  const [generated, setGenerated] = useState("");
  const [created, setCreated] = useState<{ name: string; email: string; password: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState(false);

  const errs = {
    name: !name.trim() ? "Enter the person's full name." : null,
    email: !/^\S+@\S+\.\S+$/.test(email.trim()) ? "Enter a valid email address, for example name@example.com." : null,
    password: password.length < 10 ? "Use at least 10 characters, or press Generate." : null,
  };
  const gen = () => {
    const p = generatePassword();
    setPassword(p);
    setGenerated(p);
  };

  return (
    <Card title="Add a person">
      {created && (
        <Alert kind="success" title={`${created.name} can now sign in`}>
          <p className="text-small" style={{ margin: 0 }}>Email: {created.email}</p>
          {created.password && <TempPassword value={created.password} />}
          <button className="btn btn-secondary btn-sm" onClick={() => setCreated(null)}>I have shared it - hide</button>
        </Alert>
      )}
      <form
        noValidate
        onSubmit={async (e) => {
          e.preventDefault();
          setSubmitted(true);
          setError(null);
          if (errs.name || errs.email || errs.password) return;
          setBusy(true);
          try {
            await api.post("/users", { email: email.trim(), name: name.trim(), role, password });
            toast("Person added.", "success");
            setCreated({ name: name.trim(), email: email.trim(), password: generated && generated === password ? generated : "" });
            setName(""); setEmail(""); setPassword(""); setGenerated(""); setSubmitted(false);
            await reload();
          } catch (err) {
            setError(errMsg(err));
          } finally {
            setBusy(false);
          }
        }}
      >
        {error && <Alert kind="error" title="Could not add this person">{error}</Alert>}
        <div className="field-row">
          <TextField label="Full name" value={name} onChange={setName} error={submitted ? errs.name : null} maxLength={80} autoComplete="off" />
          <TextField label="Email" type="email" value={email} onChange={setEmail} error={submitted ? errs.email : null} maxLength={160} autoComplete="off" />
        </div>
        <div className="field-row">
          <SelectField label="Role" value={role} onChange={(v) => setRole(v as Role)} options={roles.map((r) => ({ value: r, label: ROLE_LABEL[r] }))} hint={ROLE_HELP[role]} />
          <div>
            <TextField label="Temporary password" type="text" value={password} onChange={(v) => { setPassword(v); if (v !== generated) setGenerated(""); }} error={submitted ? errs.password : null} autoComplete="off" hint="At least 10 characters." />
          </div>
        </div>
        <div className="cluster" style={{ marginBottom: "var(--space-md)" }}>
          <button type="button" className="btn btn-secondary btn-sm" onClick={gen}>Generate a temporary password</button>
          {generated && <span className="text-small muted">Generated. It will be shown once after you add the person.</span>}
        </div>
        {!isAdmin && <p className="hint">Organizers can add scorekeepers, committee members and captains. Ask an administrator to add other organizers.</p>}
        <button className="btn btn-primary" disabled={busy}>{busy ? "Adding..." : "Add person"}</button>
      </form>
    </Card>
  );
}

function EditUser({ user, self, onClose, onDone }: { user: DirectoryUser; self: boolean; onClose: () => void; onDone: () => Promise<void> }) {
  const toast = useToast();
  const [name, setName] = useState(user.name);
  const [role, setRole] = useState<Role>(user.role);
  const [disabled, setDisabled] = useState(!!user.disabled);
  const [password, setPassword] = useState("");
  const [shown, setShown] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async () => {
    setError(null);
    if (!name.trim()) return setError("Enter the person's full name.");
    if (password && password.length < 10) return setError("A new password needs at least 10 characters.");
    const body: Record<string, unknown> = {};
    if (name.trim() !== user.name) body.name = name.trim();
    if (!self && role !== user.role) body.role = role;
    if (!self && disabled !== !!user.disabled) body.disabled = disabled;
    if (password) body.password = password;
    if (Object.keys(body).length === 0) return onClose();
    setBusy(true);
    try {
      await api.patch(`/users/${user.id}`, body);
      toast("Changes saved.", "success");
      if (password && password === shown) {
        // keep the dialog open so the generated password can be copied once
        setBusy(false);
        setPassword("");
        return;
      }
      await onDone();
    } catch (e) {
      setError(errMsg(e));
      setBusy(false);
    }
  };

  const savedGenerated = !!shown && !password;
  return (
    <Dialog
      open
      title={`Edit ${user.name}`}
      onClose={() => (savedGenerated ? void onDone() : onClose())}
      actions={
        savedGenerated ? (
          <button className="btn btn-primary" onClick={() => void onDone()}>Done</button>
        ) : (
          <>
            <button className="btn btn-secondary" onClick={onClose} disabled={busy}>Cancel</button>
            <button className="btn btn-primary" onClick={save} disabled={busy}>{busy ? "Saving..." : "Save changes"}</button>
          </>
        )
      }
    >
      <div className="stack">
        {error && <Alert kind="error">{error}</Alert>}
        {savedGenerated ? (
          <TempPassword value={shown} label="New temporary password" />
        ) : (
          <>
            <TextField label="Full name" value={name} onChange={setName} maxLength={80} />
            <p className="text-small" style={{ margin: 0 }}>Email: {user.email}</p>
            {self ? (
              <Alert kind="info">You cannot change your own role or disable your own account.</Alert>
            ) : (
              <>
                <SelectField label="Role" value={role} onChange={(v) => setRole(v as Role)} options={ALL_ROLES.map((r) => ({ value: r, label: ROLE_LABEL[r] }))} hint={ROLE_HELP[role]} />
                <Check label="Disabled (cannot sign in)" checked={disabled} onChange={setDisabled} hint="Their history stays in the records. You can enable the account again at any time." />
              </>
            )}
            <details className="how">
              <summary>Reset password</summary>
              <div className="stack">
                <TextField label="New password" type="text" value={password} onChange={(v) => { setPassword(v); if (v !== shown) setShown(""); }} hint="At least 10 characters. Leave empty to keep the current password." autoComplete="off" />
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => { const p = generatePassword(); setPassword(p); setShown(p); }}>Generate a temporary password</button>
              </div>
            </details>
          </>
        )}
      </div>
    </Dialog>
  );
}
