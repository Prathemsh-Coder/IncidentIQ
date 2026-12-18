import {
  useState,
  useEffect,
  useRef,
  type FormEvent,
  type ReactNode,
} from "react";
import {
  Activity,
  ArrowRight,
  CheckCircle2,
  RadioTower,
  ShieldCheck,
  Eye,
  EyeOff,
} from "lucide-react";
import { request, ApiError } from "./api.ts";
import { FieldError, type Errors } from "./Fields.tsx";
import "./account.css";
type User = { email: string };
export function Account({
  children,
}: {
  children: (user: User, logout: () => void) => ReactNode;
}) {
  const [user, setUser] = useState<User | null>();
  const [register, setRegister] = useState(false);
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [issues, setIssues] = useState<Errors>({});
  const locked = useRef(false);
  useEffect(() => {
    const expire = () => {
      setUser(null);
      setRegister(false);
      setError("Your session ended. Sign in again.");
    };
    const changed = (e: StorageEvent) => {
      if (e.key === "incident-session") location.reload();
    };
    window.addEventListener("session-ended", expire);
    window.addEventListener("storage", changed);
    request<User>("auth/me")
      .then(setUser)
      .catch((e) => {
        setUser(null);
        if (e.message !== "Sign in to continue.") setError(e.message);
      });
    return () => {
      window.removeEventListener("session-ended", expire);
      window.removeEventListener("storage", changed);
    };
  }, []);
  function changeSession(value: User | null) {
    setUser(value);
    setRegister(false);
    setShow(false);
    setError("");
    localStorage.setItem("incident-session", String(Date.now()));
  }
  async function logout() {
    try {
      await request("auth/logout", {});
      changeSession(null);
    } catch {
      setError("Could not sign out. Reconnect and try again.");
    }
  }
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (locked.current) return;
    const data = new FormData(e.currentTarget);
    setError("");
    const email = String(data.get("email") ?? "").trim();
    const password = String(data.get("password") ?? "");
    const errors: Errors = {};
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254)
      errors.email = "Enter a valid email address.";
    if (password.length < 10 || password.length > 128)
      errors.password = "Use 10 to 128 characters.";
    setIssues(errors);
    if (errors.email || errors.password) {
      e.currentTarget
        .querySelector<HTMLInputElement>(
          errors.email ? "[name=email]" : "[name=password]",
        )
        ?.focus();
      return;
    }
    locked.current = true;
    setBusy(true);
    try {
      const account = await request<User>(
        register ? "auth/register" : "auth/login",
        {
          email: data.get("email"),
          password: data.get("password"),
          ...(register ? { samples: data.has("samples") } : {}),
        },
      );
      changeSession(account);
    } catch (e) {
      if (e instanceof ApiError && e.code === "SETUP_PENDING") {
        setRegister(false);
        setShow(false);
      }
      setError((e as Error).message);
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }
  if (user === undefined)
    return <main className="wrap">Opening workspace…</main>;
  if (user)
    return (
      <>
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
        {children(user, logout)}
      </>
    );
  return (
    <main className="access">
      <section className="accessStory">
        <div className="brand">
          <span>
            <Activity size={24} />
          </span>
          IncidentIQ
        </div>
        <div className="storyBody">
          <div className="kicker">
            <RadioTower size={16} /> SERVICE MONITORING
          </div>
          <h1>
            From first alert
            <br />
            to recovery.
          </h1>
          <p>
            Track outages, record what changed and verify that your services are
            back online.
          </p>
          <div className="storyExample">
            <div>
              <strong>Checkout API</strong>
              <small>Example timeline</small>
            </div>
            <div className="signal" aria-hidden="true">
              {Array.from({ length: 36 }, (_, i) => (
                <i key={i} className={i >= 22 && i <= 24 ? "bad" : ""} />
              ))}
            </div>
            <div>
              <span>
                <CheckCircle2 size={15} /> Recovered
              </span>
              <small>2 checks passed</small>
            </div>
          </div>
        </div>
        <span className="private">
          <ShieldCheck size={17} /> Private workspace for each account
        </span>
      </section>
      <section className="accessForm">
        <form
          onSubmit={submit}
          noValidate
          onChange={(e) => {
            const key = e.target.name;
            if (issues[key]) setIssues({ ...issues, [key]: "" });
          }}
        >
          <div>
            <h2>{register ? "Create your account" : "Welcome back"}</h2>
            <p>
              {register
                ? "Start with a blank workspace or explore sample incidents."
                : "Sign in to your incident workspace."}
            </p>
          </div>
          <label>
            Email address
            <input
              name="email"
              aria-label="Email address"
              aria-invalid={!!issues.email}
              aria-describedby={issues.email ? "email-error" : undefined}
              type="email"
              required
              maxLength={254}
              autoComplete="email"
              placeholder="you@example.com"
            />
            <FieldError name="email" message={issues.email} />
          </label>
          <label>
            Password
            <div className="password">
              <input
                name="password"
                aria-label="Password"
                aria-invalid={!!issues.password}
                aria-describedby={
                  issues.password ? "password-error" : undefined
                }
                type={show ? "text" : "password"}
                minLength={10}
                maxLength={128}
                required
                autoComplete={register ? "new-password" : "current-password"}
                placeholder={
                  register ? "At least 10 characters" : "Enter your password"
                }
              />
              <button
                type="button"
                aria-label={show ? "Hide password" : "Show password"}
                onClick={() => setShow(!show)}
              >
                {show ? <EyeOff size={18} /> : <Eye size={18} />}
              </button>
            </div>
            <FieldError name="password" message={issues.password} />
          </label>
          {register && (
            <label className="samples">
              <input type="checkbox" name="samples" />
              Include fictional services and incidents
            </label>
          )}
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          <button className="primary" disabled={busy}>
            {busy ? "Please wait…" : register ? "Create account" : "Sign in"}{" "}
            <ArrowRight size={17} />
          </button>
          <div className="swap">
            {register ? "Already registered?" : "New to IncidentIQ?"}{" "}
            <button
              type="button"
              className="link"
              disabled={busy}
              onClick={() => {
                setError("");
                setIssues({});
                setRegister(!register);
                setShow(false);
              }}
            >
              {register ? "Sign in" : "Create account"}
            </button>
          </div>
        </form>
      </section>
    </main>
  );
}
