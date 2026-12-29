import { CheckCircle2, Circle, Play, Plug, Sparkles, X } from "lucide-react";
import { Link } from "react-router-dom";

export interface OnboardingState {
  hasProvider: boolean;
  hasDataset: boolean;
  hasRun: boolean;
  hasModelsSelected: boolean;
  hasViewedResults: boolean;
}

export function WelcomeModal({
  onGetStarted,
  onExploreDemo,
  onConnectProvider,
  onSkip,
  demoLoading,
}: {
  onGetStarted: () => void;
  onExploreDemo: () => void;
  onConnectProvider: () => void;
  onSkip: () => void;
  demoLoading: boolean;
}) {
  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="welcome-title">
      <div className="modal-card">
        <button type="button" className="icon-btn modal-close" onClick={onSkip} aria-label="Skip welcome">
          <X size={18} />
        </button>
        <div className="badge-pill">
          <Sparkles size={13} /> New to EvalBench
        </div>
        <h2 id="welcome-title" className="welcome-heading">
          Welcome to EvalBench — Compare AI Models. Make Smarter Decisions.
        </h2>
        <p className="muted">
          Test multiple AI models side-by-side on the exact same questions to see which one is most accurate, fastest, and most cost-effective for your needs—no guesswork required.
        </p>

        <div className="welcome-actions">
          <button type="button" className="button" onClick={onGetStarted}>
            Get Started
          </button>
          <button type="button" className="button secondary" onClick={onExploreDemo} disabled={demoLoading}>
            <Play size={14} /> {demoLoading ? "Launching demo..." : "Explore Demo"}
          </button>
          <button type="button" className="button secondary" onClick={onConnectProvider}>
            <Plug size={14} /> Connect AI Provider
          </button>
        </div>
        <p className="muted small" style={{ marginTop: 12 }}>
          Explore Demo uses clearly labeled <strong>DEMO DATA</strong> and makes zero paid API calls.
        </p>
        <button type="button" className="link-button" onClick={onSkip}>
          Skip onboarding for now
        </button>
      </div>
    </div>
  );
}

export function GettingStartedChecklist({
  state,
  onSkip,
}: {
  state: OnboardingState;
  onSkip: () => void;
}) {
  const items = [
    { done: state.hasProvider, label: "Connect your first AI provider", to: "/providers", hint: "OpenAI, Gemini, Groq, or Anthropic" },
    { done: state.hasModelsSelected, label: "Select AI models", to: "/run", hint: "Pick 2+ models to compare fairly" },
    { done: state.hasDataset, label: "Choose a question dataset", to: "/datasets", hint: "Use the sample or upload your own" },
    { done: state.hasRun, label: "Run your first benchmark", to: "/run", hint: "Demo Mode is free to try" },
    { done: state.hasViewedResults, label: "Explore comparison results", to: "/history", hint: "Review winners & raw replies" },
  ];
  const completed = items.filter((i) => i.done).length;
  const pct = Math.round((completed / items.length) * 100);

  return (
    <section className="card checklist-card">
      <div className="table-actions">
        <div>
          <h2>Getting started checklist</h2>
          <p className="muted small">{completed} of {items.length} steps complete ({pct}%)</p>
        </div>
        <button type="button" className="link-button" style={{ marginTop: 0 }} onClick={onSkip}>
          Skip checklist
        </button>
      </div>
      <div className="progress" style={{ margin: "10px 0 14px" }}>
        <div style={{ width: `${pct}%` }} />
      </div>
      <div className="checklist-grid">
        {items.map((item) => (
          <Link key={item.label} to={item.to} className={`checklist-item ${item.done ? "done" : ""}`}>
            {item.done ? <CheckCircle2 size={18} className="check-done" /> : <Circle size={18} className="check-todo" />}
            <div>
              <strong>{item.label}</strong>
              <span>{item.hint}</span>
            </div>
          </Link>
        ))}
      </div>
    </section>
  );
}
