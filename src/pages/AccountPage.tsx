import { useState } from "react";
import { Alert, Card, PageHead, TextField, useToast } from "../components/ui";
import { api, errMsg } from "../lib/api";
import { ROLE_LABEL, useAuth } from "../lib/auth";
import "../styles/manage.css";

export default function AccountPage() {
  const { user } = useAuth();
  const toast = useToast();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [again, setAgain] = useState("");
  const [submitted, setSubmitted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!user) return null;

  const errs = {
    current: !current ? "Enter your current password." : null,
    next: next.length < 10 ? "Use at least 10 characters. A few words joined together works well." : next === current ? "Choose a password that is different from your current one." : null,
    again: again !== next ? "The two new passwords do not match." : null,
  };

  return (
    <div style={{ maxWidth: "calc(var(--space-xxxl) * 10)" }}>
      <PageHead title="Your account" subtitle="Your details and password." />
      <Card title="Your details">
        <dl className="kv">
          <dt>Name</dt><dd>{user.name}</dd>
          <dt>Email</dt><dd>{user.email}</dd>
          <dt>Role</dt><dd>{ROLE_LABEL[user.role]}</dd>
        </dl>
        <p className="hint">To change your name, email or role, ask an administrator.</p>
      </Card>
      <Card title="Change your password">
        <form
          noValidate
          onSubmit={async (e) => {
            e.preventDefault();
            setSubmitted(true);
            setError(null);
            if (errs.current || errs.next || errs.again) return;
            setBusy(true);
            try {
              await api.post("/auth/password", { current, next });
              toast("Password changed.", "success");
              setCurrent(""); setNext(""); setAgain(""); setSubmitted(false);
            } catch (err) {
              setError(errMsg(err));
            } finally {
              setBusy(false);
            }
          }}
        >
          {error && <Alert kind="error" title="Could not change your password">{error}</Alert>}
          <TextField label="Current password" type="password" value={current} onChange={setCurrent} error={submitted ? errs.current : null} autoComplete="current-password" />
          <TextField label="New password" type="password" value={next} onChange={setNext} error={submitted ? errs.next : null} hint="At least 10 characters." autoComplete="new-password" />
          <TextField label="Repeat the new password" type="password" value={again} onChange={setAgain} error={submitted ? errs.again : null} autoComplete="new-password" />
          <button className="btn btn-primary" disabled={busy}>{busy ? "Saving..." : "Change password"}</button>
        </form>
      </Card>
    </div>
  );
}
