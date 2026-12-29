import { useState } from "react";
import type { FormEvent } from "react";
import { Gauge } from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { ErrorBanner } from "../components/Layout";

export function AuthPage() {
  const { login, register } = useAuth();
  const [mode, setMode] = useState<"login" | "register">("login");
  const [email, setEmail] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setPending(true);
    try {
      if (mode === "login") {
        await login(email, password);
      } else {
        await register(email, displayName, password);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Authentication failed");
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="auth-shell">
      <div className="card auth-card">
        <div className="auth-brand">
          <Gauge size={26} />
          <span>EvalBench</span>
        </div>
        <h1>{mode === "login" ? "Sign in" : "Create account"}</h1>
        <p className="muted">
          Reproducible LLM benchmarking across OpenAI, Gemini, Anthropic, Groq, and OpenAI-compatible APIs.
        </p>
        {error && <ErrorBanner message={error} />}
        <form onSubmit={handleSubmit}>
          {mode === "register" && (
            <label>
              Display name
              <input required value={displayName} onChange={(e) => setDisplayName(e.target.value)} placeholder="Alex Engineer" />
            </label>
          )}
          <label>
            Email
            <input required type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@company.com" />
          </label>
          <label>
            Password
            <input required minLength={8} type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Minimum 8 characters" />
          </label>
          <button className="button" type="submit" disabled={pending}>
            {pending ? "Please wait..." : mode === "login" ? "Sign in" : "Create account"}
          </button>
        </form>
        <button
          type="button"
          className="link-button"
          onClick={() => {
            setMode(mode === "login" ? "register" : "login");
            setError(null);
          }}
        >
          {mode === "login" ? "Need an account? Register" : "Already have an account? Sign in"}
        </button>
      </div>
    </div>
  );
}
