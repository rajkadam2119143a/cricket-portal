import { useState } from "react";
import { Navigate, useLocation, useNavigate } from "react-router-dom";
import { Alert, Card, PageHead, TextField } from "../components/ui";
import { errMsg } from "../lib/api";
import { useAuth } from "../lib/auth";

export default function LoginPage() {
  const { user, login } = useAuth();
  const nav = useNavigate();
  const loc = useLocation();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const from = (loc.state as { from?: string } | null)?.from ?? "/dashboard";
  if (user) return <Navigate to={from} replace />;
  return (
    <div style={{ maxWidth: 440, margin: "0 auto" }}>
      <PageHead title="Sign in" subtitle="For organizers, scorekeepers, committee members and captains. Spectators do not need an account." />
      <Card>
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            setError(null);
            try {
              await login(email, password);
              nav(from, { replace: true });
            } catch (err) {
              setError(errMsg(err));
            } finally {
              setBusy(false);
            }
          }}
        >
          {error && <Alert kind="error" title="Could not sign in">{error}</Alert>}
          <TextField label="Email" type="email" value={email} onChange={setEmail} autoComplete="username" required />
          <TextField label="Password" type="password" value={password} onChange={setPassword} autoComplete="current-password" required />
          <button className="btn btn-primary btn-block" disabled={busy}>{busy ? "Signing in..." : "Sign in"}</button>
        </form>
      </Card>
    </div>
  );
}
