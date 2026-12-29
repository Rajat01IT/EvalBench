import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "react-router-dom";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
  ZAxis,
} from "recharts";
import { BookOpen, Database, History, Play, Plug, Sparkles, Trophy } from "lucide-react";
import {
  DemoBanner,
  Empty,
  ErrorBanner,
  Layout,
  Metric,
  PageHeader,
  Status,
} from "../components/Layout";
import { InfoTooltip } from "../components/InfoTooltip";
import { GettingStartedChecklist, WelcomeModal } from "../components/Onboarding";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../context/ToastContext";
import { api } from "../services/api";

const ONBOARD_KEY_PREFIX = "evalbench_onboard_dismissed_";
const VIEWED_RESULTS_PREFIX = "evalbench_viewed_results_";

export function DashboardPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const toast = useToast();
  const queryClient = useQueryClient();

  const dismissKey = `${ONBOARD_KEY_PREFIX}${user?.id || "anon"}`;
  const viewedKey = `${VIEWED_RESULTS_PREFIX}${user?.id || "anon"}`;

  const [dismissed, setDismissed] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem(dismissKey) === "true";
    } catch {
      return false;
    }
  });
  const [hasViewedResults] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem(viewedKey) === "true";
    } catch {
      return false;
    }
  });
  const [demoLoading, setDemoLoading] = useState(false);

  const providers = useQuery({ queryKey: ["providers"], queryFn: api.providers });
  const benchmarks = useQuery({ queryKey: ["benchmarks"], queryFn: api.benchmarks });
  const datasets = useQuery({ queryKey: ["datasets"], queryFn: api.datasets });
  const leaderboard = useQuery({ queryKey: ["leaderboard", true], queryFn: () => api.leaderboard(true) });

  const runs = benchmarks.data || [];
  const providerList = providers.data || [];
  const datasetList = datasets.data || [];
  const lbEntries = leaderboard.data?.entries || [];

  // Real DB-derived metrics (never fabricate numbers when no runs exist)
  const latencyEntries = lbEntries.filter((e) => e.avg_latency_ms !== null);
  const avgLatencyMs = latencyEntries.length
    ? latencyEntries.reduce((s, e) => s + (e.avg_latency_ms || 0), 0) / latencyEntries.length
    : null;
  const pricedEntries = lbEntries.filter((e) => e.cost_known && e.avg_cost_per_request !== null);
  const avgCostPerReq = pricedEntries.length
    ? pricedEntries.reduce((s, e) => s + (e.avg_cost_per_request || 0), 0) / pricedEntries.length
    : null;

  const isBrandNewUser = !benchmarks.isLoading && !providers.isLoading && runs.length === 0 && providerList.length === 0;
  const showWelcome = isBrandNewUser && !dismissed;
  const allDone = providerList.length > 0 && datasetList.length > 0 && runs.length > 0 && hasViewedResults;

  function dismissOnboarding() {
    setDismissed(true);
    try {
      window.localStorage.setItem(dismissKey, "true");
    } catch {
      // ignore
    }
  }

  async function launchExploreDemo() {
    const sampleDs = datasetList.find((d) => d.is_public_demo) || datasetList[0];
    if (!sampleDs) {
      toast.info("Create or select a question set to start the demo.");
      navigate("/datasets");
      return;
    }
    setDemoLoading(true);
    try {
      const res = await api.startBenchmark({
        name: "Sample Demo Comparison",
        dataset_id: sampleDs.id,
        is_demo: true,
        models: [
          { provider_type: "openai", model_id: "gpt-4o-mini", display_name: "GPT-4o mini" },
          { provider_type: "gemini", model_id: "gemini-2.5-flash", display_name: "Gemini 2.5 Flash" },
        ],
        temperature: 0.2,
        max_output_tokens: 128,
        concurrency: 2,
        repeat_runs: 1,
      });
      dismissOnboarding();
      queryClient.invalidateQueries({ queryKey: ["benchmarks"] });
      toast.success("Launched a free Demo Mode comparison (no API keys used).");
      navigate(`/live/${res.id}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not launch demo run");
    } finally {
      setDemoLoading(false);
    }
  }

  const chartData = runs
    .slice(0, 8)
    .reverse()
    .map((run) => ({
      name: (run.name || run.id.slice(0, 6)).slice(0, 14),
      cases: run.total_cases,
      failed: run.failed_cases,
    }));

  return (
    <Layout>
      {showWelcome && (
        <WelcomeModal
          onGetStarted={() => {
            dismissOnboarding();
            navigate("/run");
          }}
          onExploreDemo={() => void launchExploreDemo()}
          onConnectProvider={() => {
            dismissOnboarding();
            navigate("/providers");
          }}
          onSkip={dismissOnboarding}
          demoLoading={demoLoading}
        />
      )}

      <PageHeader
        title={`Welcome back${user?.display_name ? `, ${user.display_name}` : ""}`}
        subtitle="EvalBench helps you test AI models side-by-side on accuracy, speed, and cost so you can pick the right model with confidence."
        actions={
          <div className="row-actions">
            <Link className="button secondary" to="/docs">
              <BookOpen size={15} /> Help Center
            </Link>
            <Link className="button" to="/run">
              <Sparkles size={15} /> Compare Models
            </Link>
          </div>
        }
      />

      {(benchmarks.error || datasets.error || providers.error) && (
        <ErrorBanner message={((benchmarks.error || datasets.error || providers.error) as Error).message} />
      )}

      <div className="stats-grid">
        <Metric
          label="Connected AI providers"
          value={providerList.length}
          hint={providerList.length ? `${providerList.filter((p) => p.active).length} active` : "Add OpenAI, Gemini, etc."}
        />
        <Metric
          label="Total benchmark runs"
          value={runs.length}
          hint={`${runs.filter((r) => r.status === "running" || r.status === "pending").length} running now`}
        />
        <Metric
          label="Avg response time"
          value={avgLatencyMs !== null ? `${avgLatencyMs.toFixed(0)} ms` : "No data"}
          hint={avgLatencyMs !== null ? (lbEntries.some((e) => e.includes_demo) ? "Includes DEMO runs" : "Real completed runs") : "Run a test to measure"}
          tooltip="avg_response_time"
        />
        <Metric
          label="Avg cost / request"
          value={avgCostPerReq !== null ? `$${avgCostPerReq.toFixed(5)}` : "N/A"}
          hint={avgCostPerReq !== null ? (pricedEntries.some((e) => e.includes_demo) ? "Includes DEMO runs" : "From sourced pricing") : "No priced runs yet"}
          tooltip="cost_per_request"
        />
      </div>

      {!dismissed && !allDone && (
        <GettingStartedChecklist
          state={{
            hasProvider: providerList.length > 0,
            hasDataset: datasetList.length > 0,
            hasRun: runs.length > 0,
            hasModelsSelected: runs.length > 0,
            hasViewedResults,
          }}
          onSkip={dismissOnboarding}
        />
      )}

      <section className="card">
        <h2>Quick actions</h2>
        <div className="quick-actions-grid">
          <Link to="/run" className="quick-action-card">
            <Sparkles size={20} />
            <div>
              <strong>Compare AI Models</strong>
              <span>Guided 4-step benchmark wizard</span>
            </div>
          </Link>
          <Link to="/providers" className="quick-action-card">
            <Plug size={20} />
            <div>
              <strong>Connect AI Provider</strong>
              <span>OpenAI, Gemini, Groq, or Anthropic</span>
            </div>
          </Link>
          <Link to="/datasets" className="quick-action-card">
            <Database size={20} />
            <div>
              <strong>Manage Question Sets</strong>
              <span>Upload CSV, JSON, or JSONL tests</span>
            </div>
          </Link>
          <button
            type="button"
            className="quick-action-card quick-action-btn"
            onClick={() => void launchExploreDemo()}
            disabled={demoLoading}
          >
            <Play size={20} />
            <div>
              <strong>{demoLoading ? "Starting demo..." : "Explore Demo Mode"}</strong>
              <span>Try EvalBench free (zero API spend)</span>
            </div>
          </button>
        </div>
      </section>

      {runs.some((r) => r.is_demo) && <DemoBanner />}

      <div className="two-column">
        <section className="card">
          <h2>Recent benchmark activity</h2>
          {chartData.length ? (
            <ResponsiveContainer width="100%" height={240}>
              <BarChart data={chartData}>
                <CartesianGrid strokeDasharray="3 3" />
                <XAxis dataKey="name" />
                <YAxis />
                <Tooltip />
                <Legend />
                <Bar dataKey="cases" fill="#4f46e5" name="Total requests" />
                <Bar dataKey="failed" fill="#ef4444" name="Failed" />
              </BarChart>
            </ResponsiveContainer>
          ) : (
            <Empty
              icon={<History size={24} />}
              title="No activity yet"
              text="Your benchmarking journey starts here. Create your first benchmark to compare AI models."
              action={<Link className="button small" to="/run">Create first benchmark</Link>}
            />
          )}
        </section>

        <section className="card">
          <div className="table-actions">
            <h2>Best-performing models</h2>
            <Link to="/analytics" className="link-inline">Full insights →</Link>
          </div>
          {lbEntries.length ? (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Model</th>
                    <th>Accuracy <InfoTooltip term="accuracy" /></th>
                    <th>Avg Speed <InfoTooltip term="latency" /></th>
                  </tr>
                </thead>
                <tbody>
                  {lbEntries.slice(0, 5).map((e) => (
                    <tr key={`${e.provider_type}:${e.model_id}`}>
                      <td>
                        <strong>{e.display_name}</strong>{" "}
                        {e.includes_demo && <span className="status">DEMO</span>}
                        <div className="muted small">{e.provider_type}</div>
                      </td>
                      <td>{e.accuracy !== null ? `${(e.accuracy * 100).toFixed(1)}%` : "N/A"}</td>
                      <td>{e.avg_latency_ms !== null ? `${e.avg_latency_ms.toFixed(0)} ms` : "N/A"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <Empty
              icon={<Trophy size={24} />}
              title="No rankings yet"
              text="Complete a benchmark run to see your top-performing models ranked by accuracy and speed."
              action={<button className="button secondary small" onClick={() => void launchExploreDemo()} disabled={demoLoading}>Try Demo Run</button>}
            />
          )}
        </section>
      </div>

      <section className="card">
        <div className="table-actions">
          <h2>Recent benchmark runs</h2>
          <Link to="/history" className="link-inline">View all history →</Link>
        </div>
        {runs.length ? (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Run</th>
                  <th>Question Set</th>
                  <th>Models</th>
                  <th>Status</th>
                  <th>Progress</th>
                  <th>Type</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {runs.slice(0, 6).map((run) => (
                  <tr key={run.id}>
                    <td><strong>{run.name || run.id.slice(0, 8)}</strong></td>
                    <td>{run.dataset_name || "—"}</td>
                    <td>{run.model_count ?? "—"}</td>
                    <td><Status value={run.status} /></td>
                    <td>{run.progress.toFixed(0)}%</td>
                    <td><span className="status">{run.is_demo ? "DEMO" : "REAL"}</span></td>
                    <td>
                      <Link to={run.status === "running" || run.status === "pending" ? `/live/${run.id}` : `/results/${run.id}`}>
                        Open →
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty
            text="Your benchmarking journey starts here. Create your first benchmark to compare AI models."
            action={<Link className="button small" to="/run">Compare Models</Link>}
          />
        )}
      </section>
    </Layout>
  );
}

export function HistoryPage() {
  const queryClient = useQueryClient();
  const toast = useToast();
  const benchmarks = useQuery({ queryKey: ["benchmarks"], queryFn: api.benchmarks });
  const remove = useMutation({
    mutationFn: api.deleteBenchmark,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["benchmarks"] });
      toast.success("Benchmark run removed.");
    },
    onError: (err: Error) => toast.error(err.message),
  });
  const runs = benchmarks.data || [];

  return (
    <Layout>
      <PageHeader
        title="Test History"
        subtitle="Browse previous comparisons, reopen full reports, or run regression checks"
        actions={
          <div className="row-actions">
            <Link className="button secondary" to="/compare">Compare two runs</Link>
            <Link className="button" to="/run">New Benchmark</Link>
          </div>
        }
      />
      {benchmarks.error && <ErrorBanner message={(benchmarks.error as Error).message} />}
      <section className="card">
        {benchmarks.isLoading ? (
          <p className="muted">Loading test history...</p>
        ) : runs.length ? (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Question Set</th>
                  <th>Status</th>
                  <th>Progress</th>
                  <th>Type</th>
                  <th>Created</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {runs.map((r) => (
                  <tr key={r.id}>
                    <td><strong>{r.name || r.id.slice(0, 8)}</strong></td>
                    <td>{r.dataset_name || "—"} {r.dataset_version ? `v${r.dataset_version}` : ""}</td>
                    <td><Status value={r.status} /></td>
                    <td>{r.completed_cases}/{r.total_cases} ({r.failed_cases} failed)</td>
                    <td><span className="status">{r.is_demo ? "DEMO" : "REAL"}</span></td>
                    <td>{new Date(r.created_at).toLocaleString()}</td>
                    <td className="row-actions">
                      <Link className="button secondary small" to={`/results/${r.id}`}>Results</Link>
                      <button
                        className="button danger small"
                        onClick={() => {
                          if (window.confirm(`Delete benchmark "${r.name || r.id.slice(0, 8)}"?`)) {
                            remove.mutate(r.id);
                          }
                        }}
                      >
                        Delete
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty
            icon={<History size={28} />}
            title="No benchmarks yet"
            text="Your benchmarking journey starts here. Create your first benchmark to compare AI models."
            action={<Link className="button" to="/run">Create your first benchmark</Link>}
          />
        )}
      </section>
    </Layout>
  );
}

export function ModelComparisonPage() {
  const runs = useQuery({ queryKey: ["benchmarks"], queryFn: api.benchmarks });
  const [runA, setRunA] = useState("");
  const [runB, setRunB] = useState("");
  const compare = useQuery({
    queryKey: ["compare", runA, runB],
    queryFn: () => api.compareRuns(runA, runB),
    enabled: !!runA && !!runB && runA !== runB,
  });

  const finishedRuns = (runs.data || []).filter((r) => r.status === "completed" || r.status === "completed_with_errors");

  return (
    <Layout>
      <PageHeader title="Run Regression Comparison" subtitle="Check whether a newer benchmark got better or worse than an earlier baseline run" />
      <section className="card">
        <div className="form-grid">
          <label>
            Newer (target) run
            <select value={runA} onChange={(e) => setRunA(e.target.value)}>
              <option value="">Select target run</option>
              {finishedRuns.map((r) => (
                <option key={r.id} value={r.id}>{r.name || r.id.slice(0, 8)} ({r.is_demo ? "DEMO" : "REAL"})</option>
              ))}
            </select>
          </label>
          <label>
            Earlier (baseline) run
            <select value={runB} onChange={(e) => setRunB(e.target.value)}>
              <option value="">Select baseline run</option>
              {finishedRuns.map((r) => (
                <option key={r.id} value={r.id}>{r.name || r.id.slice(0, 8)} ({r.is_demo ? "DEMO" : "REAL"})</option>
              ))}
            </select>
          </label>
        </div>
      </section>

      {compare.data ? (
        <section className="card">
          {compare.data.any_regression && <ErrorBanner message="Regression detected: at least one model dropped >5pp in accuracy or slowed >25%." />}
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Provider / Model</th>
                  <th>Baseline Accuracy</th>
                  <th>Target Accuracy</th>
                  <th>Change</th>
                  <th>Baseline Speed</th>
                  <th>Target Speed</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {compare.data.comparisons.map((c) => (
                  <tr key={`${c.provider_type}:${c.model_id}`}>
                    <td><strong>{c.model_id}</strong> <span className="muted small">{c.provider_type}</span></td>
                    <td>{c.baseline_accuracy !== null ? `${(c.baseline_accuracy * 100).toFixed(1)}%` : "N/A"}</td>
                    <td>{c.target_accuracy !== null ? `${(c.target_accuracy * 100).toFixed(1)}%` : "N/A"}</td>
                    <td>{c.accuracy_delta !== null ? `${(c.accuracy_delta * 100).toFixed(1)} pp` : "N/A"}</td>
                    <td>{c.baseline_latency_ms !== null ? `${c.baseline_latency_ms.toFixed(0)} ms` : "N/A"}</td>
                    <td>{c.target_latency_ms !== null ? `${c.target_latency_ms.toFixed(0)} ms` : "N/A"}</td>
                    <td><Status value={c.regression_detected ? "failed" : "completed"} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : (
        <section className="card">
          <Empty
            text="Select two different completed runs above to see accuracy and speed changes."
            action={finishedRuns.length < 2 ? <Link className="button secondary small" to="/run">Run a benchmark</Link> : undefined}
          />
        </section>
      )}
    </Layout>
  );
}

export function AnalyticsPage() {
  const [includeDemo, setIncludeDemo] = useState(true);
  const leaderboard = useQuery({
    queryKey: ["leaderboard", includeDemo],
    queryFn: () => api.leaderboard(includeDemo),
  });

  const entries = leaderboard.data?.entries || [];
  const paretoData = entries
    .filter((e) => e.accuracy !== null && e.avg_latency_ms !== null)
    .map((e) => ({
      name: e.display_name,
      accuracy: Number(((e.accuracy || 0) * 100).toFixed(2)),
      latency: Number((e.avg_latency_ms || 0).toFixed(1)),
      samples: e.sample_size,
    }));

  return (
    <Layout>
      <PageHeader
        title="Insights & Leaderboard"
        subtitle="See which AI models deliver the best balance of accuracy, response speed, and cost across your runs"
        actions={
          <label className="checkbox-inline">
            <input type="checkbox" checked={includeDemo} onChange={(e) => setIncludeDemo(e.target.checked)} />
            <span>Include demo runs</span>
          </label>
        }
      />
      {includeDemo && entries.some((e) => e.includes_demo) && <DemoBanner />}
      {leaderboard.error && <ErrorBanner message={(leaderboard.error as Error).message} />}

      <div className="two-column">
        <section className="card">
          <h2>Accuracy vs. Speed (Pareto Chart) <InfoTooltip term="latency" /></h2>
          <p className="muted small" style={{ marginTop: -8, marginBottom: 12 }}>
            Models closer to the top-left are both more accurate and faster.
          </p>
          {paretoData.length ? (
            <ResponsiveContainer width="100%" height={280}>
              <ScatterChart>
                <CartesianGrid strokeDasharray="3 3" />
                <XAxis type="number" dataKey="latency" name="Avg Latency" unit="ms" />
                <YAxis type="number" dataKey="accuracy" name="Accuracy" unit="%" domain={[0, 100]} />
                <ZAxis type="number" dataKey="samples" range={[70, 320]} name="Samples" />
                <Tooltip cursor={{ strokeDasharray: "3 3" }} />
                <Legend />
                <Scatter name="Models" data={paretoData} fill="#4f46e5" />
              </ScatterChart>
            </ResponsiveContainer>
          ) : (
            <Empty
              text="Complete a benchmark to visualize the speed-vs-accuracy tradeoff."
              action={<Link className="button small" to="/run">Compare Models</Link>}
            />
          )}
        </section>

        <section className="card">
          <h2>Cost per Request Comparison <InfoTooltip term="cost_per_request" /></h2>
          <p className="muted small" style={{ marginTop: -8, marginBottom: 12 }}>
            Lower bars indicate cheaper requests. Unpriced models are excluded rather than guessed.
          </p>
          {entries.some((e) => e.cost_known) ? (
            <ResponsiveContainer width="100%" height={280}>
              <BarChart
                data={entries
                  .filter((e) => e.cost_known)
                  .map((e) => ({ name: e.display_name, cost: Number((e.avg_cost_per_request || 0).toFixed(6)) }))}
              >
                <CartesianGrid strokeDasharray="3 3" />
                <XAxis dataKey="name" />
                <YAxis />
                <Tooltip />
                <Bar dataKey="cost" fill="#0f766e" name="Avg USD/req" />
              </BarChart>
            </ResponsiveContainer>
          ) : (
            <Empty
              text="No priced runs yet. Add official rates under Settings → Pricing."
              action={<Link className="button secondary small" to="/pricing">Manage Pricing</Link>}
            />
          )}
        </section>
      </div>

      <section className="card">
        <h2>Historical Leaderboard</h2>
        {entries.length ? (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Model</th>
                  <th>Provider</th>
                  <th>Runs / Questions</th>
                  <th>Accuracy <InfoTooltip term="accuracy" /></th>
                  <th>Avg / P95 Speed <InfoTooltip term="p95" /></th>
                  <th>Avg Cost/Req <InfoTooltip term="cost_per_request" /></th>
                  <th>Reliability <InfoTooltip term="reliability" /></th>
                </tr>
              </thead>
              <tbody>
                {entries.map((e) => (
                  <tr key={`${e.provider_type}:${e.model_id}`}>
                    <td><strong>{e.display_name}</strong> {e.includes_demo && <span className="status">DEMO</span>}</td>
                    <td>{e.provider_type}</td>
                    <td>{e.run_count} / {e.sample_size}</td>
                    <td>{e.accuracy !== null ? `${(e.accuracy * 100).toFixed(1)}%` : "N/A"}</td>
                    <td>
                      {e.avg_latency_ms !== null ? `${e.avg_latency_ms.toFixed(0)} ms` : "N/A"} /{" "}
                      {e.p95_latency_ms !== null ? `${e.p95_latency_ms.toFixed(0)} ms` : "N/A"}
                    </td>
                    <td>{e.cost_known && e.avg_cost_per_request !== null ? `$${e.avg_cost_per_request.toFixed(6)}` : "Pricing unavailable"}</td>
                    <td>{e.success_rate !== null ? `${(e.success_rate * 100).toFixed(1)}%` : "N/A"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty
            text="Your benchmarking journey starts here. Create your first benchmark to compare AI models."
            action={<Link className="button small" to="/run">Compare Models</Link>}
          />
        )}
      </section>
    </Layout>
  );
}
