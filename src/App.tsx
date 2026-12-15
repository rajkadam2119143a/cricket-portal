import { lazy, Suspense } from "react";
import { Link, NavLink, Outlet, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import { Loading } from "./components/ui";
import { ROLE_LABEL, RequireAuth, useAuth } from "./lib/auth";

// Page modules (one per route). Each default-exports a component.
const HomePage = lazy(() => import("./pages/HomePage"));
const TournamentPage = lazy(() => import("./pages/TournamentPage"));
const MatchPage = lazy(() => import("./pages/MatchPage"));
const LoginPage = lazy(() => import("./pages/LoginPage"));
const DashboardPage = lazy(() => import("./pages/DashboardPage"));
const PeoplePage = lazy(() => import("./pages/PeoplePage"));
const AccountPage = lazy(() => import("./pages/AccountPage"));
const TournamentNewPage = lazy(() => import("./pages/TournamentNewPage"));
const TournamentManagePage = lazy(() => import("./pages/TournamentManagePage"));
const ScoringPage = lazy(() => import("./pages/ScoringPage"));
const NotFound = () => (
  <div className="container"><div className="empty"><h3>Page not found</h3><p>That page does not exist. Try the home page.</p><Link className="btn btn-primary" to="/">Go home</Link></div></div>
);

function Layout() {
  const { user, logout } = useAuth();
  const nav = useNavigate();
  const loc = useLocation();
  return (
    <>
      <a className="skip-link" href="#main">Skip to content</a>
      <header className="app-header">
        <div className="container app-header__bar">
          <Link to="/" className="brand">Underarm Cricket Portal</Link>
          <nav className="nav" aria-label="Main">
            <NavLink to="/" end>Matches</NavLink>
            {user ? (
              <>
                <NavLink to="/dashboard" end>{ROLE_LABEL[user.role]} home</NavLink>
                {(user.role === "admin" || user.role === "organizer") && <NavLink to="/dashboard/people">People</NavLink>}
                <NavLink to="/dashboard/account">Account</NavLink>
                <button onClick={async () => { await logout(); nav("/"); }}>Sign out</button>
              </>
            ) : (
              loc.pathname !== "/login" && <NavLink to="/login">Sign in</NavLink>
            )}
          </nav>
        </div>
      </header>
      <main id="main" className="main">
        <div className="container">
          <Suspense fallback={<Loading />}><Outlet /></Suspense>
        </div>
      </main>
      <footer className="app-footer">
        <div className="container">Scores are recorded ball by ball by the match scorekeeper. Standings, awards and results are calculated automatically from the published rules.</div>
      </footer>
    </>
  );
}

export default function App() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<HomePage />} />
        <Route path="t/:ref" element={<TournamentPage />} />
        <Route path="m/:id" element={<MatchPage />} />
        <Route path="login" element={<LoginPage />} />
        <Route path="dashboard" element={<RequireAuth><DashboardPage /></RequireAuth>} />
        <Route path="dashboard/people" element={<RequireAuth roles={["admin", "organizer"]}><PeoplePage /></RequireAuth>} />
        <Route path="dashboard/account" element={<RequireAuth><AccountPage /></RequireAuth>} />
        <Route path="dashboard/new" element={<RequireAuth roles={["admin", "organizer"]}><TournamentNewPage /></RequireAuth>} />
        <Route path="dashboard/t/:id" element={<RequireAuth><TournamentManagePage /></RequireAuth>} />
        <Route path="dashboard/score/:id" element={<RequireAuth><ScoringPage /></RequireAuth>} />
        <Route path="*" element={<NotFound />} />
      </Route>
    </Routes>
  );
}
