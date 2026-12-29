import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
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
import {
  DemoBanner,
  Empty,
  ErrorBanner,
  Layout,
  Metric,
  PageHeader,
  Status,
} from "../components/Layout";
import { api } from "../services/api";

export function DashboardPage() {
  const benchmarks = useQuery({ queryKey: ["benchmarks"], queryFn: api.benchmarks });
  const datasets = useQuery({ queryKey: ["datasets"], queryFn: api.datasets });
  const runs = benchmarks.data || [];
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
      <PageHeader
        title="Dashboard"
        subtitle="Monitor your LLM benchmark portfolio, reliability, and model evaluations"
        actions={<Link className="button" to="/run">New Benchmark</Link>}
      />
      {(benchmarks.error || datasets.error) && (
        <ErrorBanner message={((benchmarks.error || datasets.error) as Error).message} />
      )}
      <div className="stats-grid">
        <Metric label="Benchmark runs" value={runs.length} />
        <Metric label="Datasets" value={datasets.data?.length || 0} />
        <Metric label="Test cases" value={(datasets.data || []).reduce((sum, d) => sum + d.test_case_count, 0)} />
        <Metric label="Active runs" value={runs.filter((r) => r.status === "running" || r.status === "pending").length} />
      </div>
      {runs.some((r) => r.is_demo) && <DemoBanner />}
      <section className="card">
        <h2>Benchmark activity</h2>
        {chartData.length ? (
          <ResponsiveContainer width="100%" height={260}>
            <BarChart data={chartData}>
              <CartesianGrid strokeDasharray="3 3" />
              <XAxis dataKey="name" />
              <YAxis />
              <Tooltip />
              <Legend />
              <Bar dataKey="cases" fill="#4f46e5" name="Total cases" />
              <Bar dataKey="failed" fill="#ef4444" name="Failed" />
            </BarChart>
          </ResponsiveContainer>
        ) : (
          <Empty text="Run a benchmark to populate activity." />
        )}
      </section>
      <section className="card">
        <div className="table-actions">
          <h2>Recent benchmark runs</h2>
          <Link to="/history" className="link-inline">View all</Link>
        </div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Run</th>
                <th>Dataset</th>
                <th>Models</th>
                <th>Status</th>
                <th>Progress</th>
                <th>Type</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {runs.slice(0, 8).map((run) => (
                <tr key={run.id}>
                  <td><strong>{run.name || run.id.slice(0, 8)}</strong></td>
                  <td>{run.dataset_name || "—"}</td>
                  <td>{run.model_count ?? "—"}</td>
                  <td><Status value={run.status} /></td>
                  <td>{run.progress.toFixed(0)}%</td>
                  <td>{run.is_demo ? "DEMO" : "REAL"}</td>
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
      </section>
    </Layout>
  );
}

export function HistoryPage() {
  const queryClient = useQueryClient();
  const benchmarks = useQuery({ queryKey: ["benchmarks"], queryFn: api.benchmarks });
  const remove = useMutation({
    mutationFn: api.deleteBenchmark,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["benchmarks"] }),
  });
  const runs = benchmarks.data || [];

  return (
    <Layout>
      <PageHeader title="Benchmark History" subtitle="Browse, inspect, or remove previous benchmark runs" />
      {benchmarks.error && <ErrorBanner message={(benchmarks.error as Error).message} />}
      <section className="card">
        {runs.length ? (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Dataset</th>
                  <th>Status</th>
                  <th>Completed / Failed</th>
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
                    <td>{r.is_demo ? "DEMO" : "REAL"}</td>
                    <td>{new Date(r.created_at).toLocaleString()}</td>
                    <td className="row-actions">
                      <Link className="button secondary small" to={`/results/${r.id}`}>Results</Link>
                      <button className="button danger small" onClick={() => remove.mutate(r.id)}>Delete</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty text="No benchmark runs recorded yet." />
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
      <PageHeader title="Model Comparison & Regression" subtitle="Compare any benchmark run against a baseline to detect accuracy drops or latency regressions" />
      <section className="card">
        <div className="form-grid">
          <label>
            Target run
            <select value={runA} onChange={(e) => setRunA(e.target.value)}>
              <option value="">Select target run</option>
              {finishedRuns.map((r) => (
                <option key={r.id} value={r.id}>{r.name || r.id.slice(0, 8)} ({r.is_demo ? "DEMO" : "REAL"})</option>
              ))}
            </select>
          </label>
          <label>
            Baseline run
            <select value={runB} onChange={(e) => setRunB(e.target.value)}>
              <option value="">Select baseline run</option>
              {finishedRuns.map((r) => (
                <option key={r.id} value={r.id}>{r.name || r.id.slice(0, 8)} ({r.is_demo ? "DEMO" : "REAL"})</option>
              ))}
            </select>
          </label>
        </div>
      </section>

      {compare.data && (
        <section className="card">
          {compare.data.any_regression && <ErrorBanner message="One or more models regressed (>5pp accuracy drop or >25% slower latency)." />}
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Provider / Model</th>
                  <th>Baseline Acc</th>
                  <th>Target Acc</th>
                  <th>Acc Delta</th>
                  <th>Baseline Latency</th>
                  <th>Target Latency</th>
                  <th>Regression</th>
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
      )}
      {!compare.data && <section className="card"><Empty text="Select two different completed runs to compare." /></section>}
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
        title="Analytics & Historical Leaderboard"
        subtitle="Cross-run model performance, latency vs accuracy Pareto frontier, and cost efficiency"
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
          <h2>Accuracy vs. Latency Pareto Chart</h2>
          {paretoData.length ? (
            <ResponsiveContainer width="100%" height={280}>
              <ScatterChart>
                <CartesianGrid strokeDasharray="3 3" />
                <XAxis type="number" dataKey="latency" name="Avg Latency" unit="ms" />
                <YAxis type="number" dataKey="accuracy" name="Accuracy" unit="%" domain={[0, 100]} />
                <ZAxis type="number" dataKey="samples" range={[60, 300]} name="Samples" />
                <Tooltip cursor={{ strokeDasharray: "3 3" }} />
                <Legend />
                <Scatter name="Models" data={paretoData} fill="#4f46e5" />
              </ScatterChart>
            </ResponsiveContainer>
          ) : (
            <Empty text="Run completed benchmarks to populate the Pareto chart." />
          )}
        </section>

        <section className="card">
          <h2>Cost per Request Comparison</h2>
          {entries.some((e) => e.cost_known) ? (
            <ResponsiveContainer width="100%" height={280}>
              <BarChart data={entries.filter((e) => e.cost_known).map((e) => ({ name: e.display_name, cost: Number((e.avg_cost_per_request || 0).toFixed(6)) }))}>
                <CartesianGrid strokeDasharray="3 3" />
                <XAxis dataKey="name" />
                <YAxis />
                <Tooltip />
                <Bar dataKey="cost" fill="#0f766e" name="Avg USD/req" />
              </BarChart>
            </ResponsiveContainer>
          ) : (
            <Empty text="No priced benchmark runs yet. Configure pricing in Pricing." />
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
                  <th>Runs / Samples</th>
                  <th>Accuracy</th>
                  <th>Avg / P95 Latency</th>
                  <th>Avg Cost/Req</th>
                  <th>Success Rate</th>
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
          <Empty text="No completed benchmarks found." />
        )}
      </section>
    </Layout>
  );
}
