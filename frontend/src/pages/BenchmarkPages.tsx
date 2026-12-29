import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useParams } from "react-router-dom";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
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
import { api, escapeCsvCell } from "../services/api";
import type { ModelResult } from "../types";

const TERMINAL = new Set(["completed", "completed_with_errors", "failed", "cancelled"]);

interface SelectedModelRow {
  provider_id: string;
  provider_type: string;
  model_id: string;
  display_name: string;
}

export function NewBenchmarkPage() {
  const navigate = useNavigate();
  const datasets = useQuery({ queryKey: ["datasets"], queryFn: api.datasets });
  const providers = useQuery({ queryKey: ["providers"], queryFn: api.providers });
  const catalog = useQuery({ queryKey: ["models"], queryFn: api.models });
  const prompts = useQuery({ queryKey: ["prompts"], queryFn: api.prompts });
  const runs = useQuery({ queryKey: ["benchmarks"], queryFn: api.benchmarks });

  const [name, setName] = useState("");
  const [datasetId, setDatasetId] = useState("");
  const [temperature, setTemperature] = useState(0.2);
  const [maxTokens, setMaxTokens] = useState(1024);
  const [concurrency, setConcurrency] = useState(3);
  const [repeatRuns, setRepeatRuns] = useState(1);
  const [maxRetries, setMaxRetries] = useState(2);
  const [stream, setStream] = useState(false);
  const [isDemo, setIsDemo] = useState(true);
  const [promptId, setPromptId] = useState("");
  const [baselineRunId, setBaselineRunId] = useState("");
  const [extraEvalMethods, setExtraEvalMethods] = useState<string[]>([]);
  const [selectedModels, setSelectedModels] = useState<SelectedModelRow[]>([
    { provider_id: "", provider_type: "openai", model_id: "gpt-4o-mini", display_name: "GPT-4o mini" },
    { provider_id: "", provider_type: "gemini", model_id: "gemini-1.5-flash", display_name: "Gemini 1.5 Flash" },
  ]);

  const start = useMutation({
    mutationFn: api.startBenchmark,
    onSuccess: (data) => navigate(`/live/${data.id}`),
  });

  function updateModel(idx: number, patch: Partial<SelectedModelRow>) {
    setSelectedModels((rows) => rows.map((row, i) => (i === idx ? { ...row, ...patch } : row)));
  }

  function addModelRow() {
    setSelectedModels((rows) => [
      ...rows,
      { provider_id: "", provider_type: "anthropic", model_id: "claude-3-5-haiku-latest", display_name: "Claude 3.5 Haiku" },
    ]);
  }

  function removeModelRow(idx: number) {
    setSelectedModels((rows) => rows.filter((_, i) => i !== idx));
  }

  function toggleEval(method: string) {
    setExtraEvalMethods((prev) => (prev.includes(method) ? prev.filter((m) => m !== method) : [...prev, method]));
  }

  const availableModelsFor = (providerType: string) =>
    catalog.data?.find((c) => c.provider_type === providerType)?.models || [];

  return (
    <Layout>
      <PageHeader title="New Benchmark" subtitle="Configure multi-model evaluations with consistent prompts, parameters, and reproducible settings" />
      <section className="card form-card">
        {start.error && <ErrorBanner message={(start.error as Error).message} />}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!datasetId || selectedModels.length === 0) return;
            start.mutate({
              name: name || undefined,
              dataset_id: datasetId,
              models: selectedModels.map((m) => ({
                provider_id: m.provider_id || null,
                provider_type: m.provider_type,
                model_id: m.model_id,
                display_name: m.display_name || m.model_id,
              })),
              temperature,
              max_output_tokens: maxTokens,
              concurrency,
              repeat_runs: repeatRuns,
              max_retries: maxRetries,
              stream,
              is_demo: isDemo,
              prompt_template_id: promptId || null,
              baseline_run_id: baselineRunId || null,
              evaluation_methods: extraEvalMethods,
            });
          }}
        >
          <div className="form-grid">
            <label>
              Run name (optional)
              <input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Reasoning Q1 Comparison" />
            </label>
            <label>
              Dataset
              <select required value={datasetId} onChange={(e) => setDatasetId(e.target.value)}>
                <option value="">Select a dataset</option>
                {(datasets.data || []).map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name} (v{d.version}, {d.test_case_count} cases){d.is_public_demo ? " [DEMO]" : ""}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="section-box">
            <div className="table-actions">
              <h2>Models to compare ({selectedModels.length})</h2>
              <button type="button" className="button secondary small" onClick={addModelRow} disabled={selectedModels.length >= 10}>
                + Add model
              </button>
            </div>
            {selectedModels.map((row, idx) => (
              <div className="model-config-row" key={idx}>
                <label>
                  Provider
                  <select
                    value={row.provider_id ? `id:${row.provider_id}` : `type:${row.provider_type}`}
                    onChange={(e) => {
                      const val = e.target.value;
                      if (val.startsWith("id:")) {
                        const p = (providers.data || []).find((item) => item.id === val.slice(3));
                        if (p) updateModel(idx, { provider_id: p.id, provider_type: p.provider_type });
                      } else {
                        updateModel(idx, { provider_id: "", provider_type: val.slice(5) });
                      }
                    }}
                  >
                    {(providers.data || []).length > 0 && (
                      <optgroup label="Configured provider keys">
                        {(providers.data || []).map((p) => (
                          <option key={p.id} value={`id:${p.id}`}>{p.name} ({p.provider_type})</option>
                        ))}
                      </optgroup>
                    )}
                    <optgroup label="Provider types">
                      <option value="type:openai">openai</option>
                      <option value="type:gemini">gemini</option>
                      <option value="type:anthropic">anthropic</option>
                      <option value="type:groq">groq</option>
                      <option value="type:openai-compatible">openai-compatible</option>
                    </optgroup>
                  </select>
                </label>
                <label>
                  Model ID
                  <input
                    required
                    list={`models-${idx}`}
                    value={row.model_id}
                    onChange={(e) => updateModel(idx, { model_id: e.target.value, display_name: e.target.value })}
                  />
                  <datalist id={`models-${idx}`}>
                    {availableModelsFor(row.provider_type).map((m) => (
                      <option key={m} value={m} />
                    ))}
                  </datalist>
                </label>
                <label>
                  Display name
                  <input value={row.display_name} onChange={(e) => updateModel(idx, { display_name: e.target.value })} />
                </label>
                <button
                  type="button"
                  className="button danger small"
                  onClick={() => removeModelRow(idx)}
                  disabled={selectedModels.length <= 1}
                >
                  Remove
                </button>
              </div>
            ))}
          </div>

          <div className="form-grid">
            <label>
              Temperature ({temperature.toFixed(1)})
              <input
                type="number"
                min="0"
                max="2"
                step="0.1"
                value={temperature}
                onChange={(e) => setTemperature(Number(e.target.value))}
              />
            </label>
            <label>
              Max output tokens
              <input
                type="number"
                min="1"
                max="32768"
                value={maxTokens}
                onChange={(e) => setMaxTokens(Number(e.target.value))}
              />
            </label>
            <label>
              Concurrency
              <input
                type="number"
                min="1"
                max="20"
                value={concurrency}
                onChange={(e) => setConcurrency(Number(e.target.value))}
              />
            </label>
            <label>
              Repeat runs
              <input
                type="number"
                min="1"
                max="10"
                value={repeatRuns}
                onChange={(e) => setRepeatRuns(Number(e.target.value))}
              />
            </label>
            <label>
              Max retries (429/5xx)
              <input
                type="number"
                min="0"
                max="5"
                value={maxRetries}
                onChange={(e) => setMaxRetries(Number(e.target.value))}
              />
            </label>
            <label>
              Prompt template (optional)
              <select value={promptId} onChange={(e) => setPromptId(e.target.value)}>
                <option value="">Raw test case input</option>
                {(prompts.data || []).map((p) => (
                  <option key={p.id} value={p.id}>{p.name} (v{p.version})</option>
                ))}
              </select>
            </label>
            <label>
              Regression baseline (optional)
              <select value={baselineRunId} onChange={(e) => setBaselineRunId(e.target.value)}>
                <option value="">None</option>
                {(runs.data || []).filter((r) => TERMINAL.has(r.status)).map((r) => (
                  <option key={r.id} value={r.id}>{r.name || r.id.slice(0, 8)} ({r.status})</option>
                ))}
              </select>
            </label>
          </div>

          <div className="checkbox-row">
            <label className="checkbox-inline">
              <input type="checkbox" checked={isDemo} onChange={(e) => setIsDemo(e.target.checked)} />
              <span>Demo mode (synthetic outputs, zero API spend)</span>
            </label>
            <label className="checkbox-inline">
              <input type="checkbox" checked={stream} onChange={(e) => setStream(e.target.checked)} />
              <span>Enable streaming (measure TTFT & tokens/sec)</span>
            </label>
          </div>

          <div>
            <span className="muted small" style={{ display: "block", marginBottom: 6 }}>Additional evaluators (run alongside each case's default evaluator):</span>
            <div className="checkbox-row">
              {["exact_match", "contains", "keyword_match", "json_validation", "numeric_tolerance"].map((m) => (
                <label className="checkbox-inline" key={m}>
                  <input type="checkbox" checked={extraEvalMethods.includes(m)} onChange={() => toggleEval(m)} />
                  <span>{m}</span>
                </label>
              ))}
            </div>
          </div>

          <button className="button" type="submit" disabled={start.isPending || !datasetId}>
            {start.isPending ? "Starting benchmark..." : "Start benchmark"}
          </button>
        </form>
      </section>
    </Layout>
  );
}

export function LiveBenchmarkPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const run = useQuery({
    queryKey: ["run", id],
    queryFn: () => api.benchmark(id!),
    enabled: !!id,
    refetchInterval: (query) => {
      const status = query.state.data?.status;
      return status && TERMINAL.has(status) ? false : 1000;
    },
  });

  const cancel = useMutation({
    mutationFn: () => api.cancelBenchmark(id!),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["run", id] });
      queryClient.invalidateQueries({ queryKey: ["benchmarks"] });
    },
  });

  if (run.error) {
    return (
      <Layout>
        <PageHeader title="Live Benchmark" subtitle="Unable to load benchmark status" />
        <ErrorBanner message={(run.error as Error).message} />
      </Layout>
    );
  }

  if (!run.data) {
    return (
      <Layout>
        <PageHeader title="Live Benchmark" subtitle="Loading benchmark status..." />
      </Layout>
    );
  }

  const data = run.data;
  const isTerminal = TERMINAL.has(data.status);

  return (
    <Layout>
      <PageHeader
        title={data.name || "Live Benchmark"}
        subtitle={data.is_demo ? "DEMO DATA — synthetic execution" : "Real provider execution"}
        actions={
          <div className="row-actions">
            {!isTerminal && (
              <button className="button danger" onClick={() => cancel.mutate()} disabled={cancel.isPending}>
                {cancel.isPending ? "Cancelling..." : "Cancel run"}
              </button>
            )}
            <button className="button" onClick={() => navigate(`/results/${id}`)}>
              View results
            </button>
          </div>
        }
      />
      {data.is_demo && <DemoBanner text="DEMO DATA — No external provider API calls are made during this run." />}
      {data.error_message && <ErrorBanner message={data.error_message} />}
      {cancel.error && <ErrorBanner message={(cancel.error as Error).message} />}

      <section className="card">
        <div className="progress-head">
          <Status value={data.status} />
          <strong>{data.progress.toFixed(0)}%</strong>
        </div>
        <div className="progress">
          <div style={{ width: `${data.progress}%` }} />
        </div>
        <div className="stats-grid" style={{ marginTop: 16 }}>
          <Metric label="Completed" value={data.completed_cases} />
          <Metric label="Failed" value={data.failed_cases} />
          <Metric label="Total" value={data.total_cases} />
          <Metric label="Models" value={data.models?.length || 0} />
        </div>
      </section>

      <section className="card">
        <h2>Model-wise progress</h2>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Model</th>
                <th>Provider</th>
                <th>Status</th>
                <th>Completed</th>
                <th>Failed</th>
              </tr>
            </thead>
            <tbody>
              {(data.models || []).map((m) => (
                <tr key={m.id}>
                  <td><strong>{m.display_name}</strong> <span className="muted small">{m.model_id}</span></td>
                  <td>{m.provider_type}</td>
                  <td><Status value={m.status} /></td>
                  <td>{m.completed_cases}</td>
                  <td>{m.failed_cases}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </Layout>
  );
}

export function ResultsPage() {
  const { id } = useParams();
  const [onlyFailed, setOnlyFailed] = useState(false);
  const [onlyDisagreements, setOnlyDisagreements] = useState(false);

  const run = useQuery({ queryKey: ["run", id], queryFn: () => api.benchmark(id!), enabled: !!id });
  const results = useQuery({ queryKey: ["results", id], queryFn: () => api.results(id!), enabled: !!id });
  const analytics = useQuery({ queryKey: ["analytics", id], queryFn: () => api.analytics(id!), enabled: !!id });
  const cases = useQuery({
    queryKey: ["cases", id, onlyFailed, onlyDisagreements],
    queryFn: () => api.cases(id!, { only_failed: onlyFailed, only_disagreements: onlyDisagreements, limit: 100 }),
    enabled: !!id,
  });
  const regression = useQuery({
    queryKey: ["compare", id, run.data?.baseline_run_id],
    queryFn: () => api.compareRuns(id!, run.data!.baseline_run_id!),
    enabled: !!id && !!run.data?.baseline_run_id,
  });

  if (results.error) {
    return (
      <Layout>
        <PageHeader title="Benchmark Results" subtitle="Error loading results" />
        <ErrorBanner message={(results.error as Error).message} />
      </Layout>
    );
  }

  const models = results.data?.models || [];
  const accuracyData = models
    .filter((m) => m.accuracy !== null)
    .map((m) => ({ name: m.display_name, accuracy: Number(((m.accuracy || 0) * 100).toFixed(2)) }));
  const latencyData = models
    .filter((m) => m.latency.average !== null)
    .map((m) => ({
      name: m.display_name,
      avg: Number((m.latency.average || 0).toFixed(1)),
      p95: Number((m.latency.p95 || 0).toFixed(1)),
    }));

  function exportResults(type: "csv" | "json") {
    if (!results.data) return;
    let content: string;
    if (type === "json") {
      content = JSON.stringify({ results: results.data, analytics: analytics.data }, null, 2);
    } else {
      const header = [
        "model", "provider", "accuracy", "ci_low", "ci_high",
        "avg_latency_ms", "p95_latency_ms", "tokens", "estimated_cost",
        "cost_known", "cost_per_correct", "error_rate", "timeouts", "rate_limits",
      ];
      const rows = models.map((m) => [
        m.display_name, m.provider_type, m.accuracy ?? "", m.accuracy_ci.low ?? "", m.accuracy_ci.high ?? "",
        m.latency.average ?? "", m.latency.p95 ?? "", m.token_usage.total,
        m.cost_known && m.estimated_cost !== null ? m.estimated_cost : "Pricing unavailable",
        m.cost_known, m.cost_per_correct_answer ?? "", m.error_rate ?? "",
        m.reliability.timeout_count, m.reliability.rate_limit_count,
      ].map(escapeCsvCell).join(","));
      content = [header.join(","), ...rows].join("\n");
    }
    const blob = new Blob([content], { type: type === "json" ? "application/json" : "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `benchmark-${id}.${type}`;
    anchor.click();
    URL.revokeObjectURL(url);
  }

  return (
    <Layout>
      <PageHeader
        title={results.data?.name || "Benchmark Results"}
        subtitle={results.data?.is_demo ? "DEMO DATA — synthetic benchmark results" : `Real benchmark results · ${results.data?.dataset_name || ""}`}
        actions={
          <div className="row-actions">
            <button className="button secondary" onClick={() => exportResults("csv")}>Export CSV</button>
            <button className="button secondary" onClick={() => exportResults("json")}>Export JSON</button>
            <Link className="button secondary" to={`/live/${id}`}>Live status</Link>
          </div>
        }
      />
      {results.data?.is_demo && <DemoBanner text="DEMO DATA — Do not interpret these synthetic metrics as real model performance." />}

      <div className="two-column">
        <section className="card">
          <h2>Accuracy (%) — Deterministic</h2>
          {accuracyData.length ? (
            <ResponsiveContainer width="100%" height={260}>
              <BarChart data={accuracyData}>
                <CartesianGrid strokeDasharray="3 3" />
                <XAxis dataKey="name" />
                <YAxis domain={[0, 100]} unit="%" />
                <Tooltip />
                <Bar dataKey="accuracy" fill="#4f46e5" name="Accuracy %" />
              </BarChart>
            </ResponsiveContainer>
          ) : (
            <Empty text="No deterministic accuracy scores available (N/A)." />
          )}
        </section>

        <section className="card">
          <h2>Latency (ms) — Successful requests only</h2>
          {latencyData.length ? (
            <ResponsiveContainer width="100%" height={260}>
              <BarChart data={latencyData}>
                <CartesianGrid strokeDasharray="3 3" />
                <XAxis dataKey="name" />
                <YAxis unit="ms" />
                <Tooltip />
                <Legend />
                <Bar dataKey="avg" fill="#06b6d4" name="Avg ms" />
                <Bar dataKey="p95" fill="#0f766e" name="P95 ms" />
              </BarChart>
            </ResponsiveContainer>
          ) : (
            <Empty text="No successful request latencies recorded." />
          )}
        </section>
      </div>

      <section className="card">
        <h2>Model rankings & reliability</h2>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Model</th>
                <th>Accuracy (Wilson 95% CI)</th>
                <th>Avg / P95 Latency</th>
                <th>TTFT / Tok/s</th>
                <th>Tokens</th>
                <th>Cost</th>
                <th>Cost / Correct</th>
                <th>Error / Retries</th>
              </tr>
            </thead>
            <tbody>
              {models.map((m: ModelResult) => (
                <tr key={m.benchmark_model_id}>
                  <td>
                    <strong>{m.display_name}</strong>
                    <div className="muted small">{m.provider_type} · {m.model_id}</div>
                  </td>
                  <td>
                    {m.accuracy === null ? "N/A" : `${(m.accuracy * 100).toFixed(1)}%`}
                    {m.accuracy_ci.low !== null && m.accuracy_ci.high !== null && (
                      <div className="muted small">[{((m.accuracy_ci.low) * 100).toFixed(1)}%, {((m.accuracy_ci.high) * 100).toFixed(1)}%]</div>
                    )}
                  </td>
                  <td>
                    {m.latency.average !== null ? `${m.latency.average.toFixed(0)} ms` : "N/A"} /{" "}
                    {m.latency.p95 !== null ? `${m.latency.p95.toFixed(0)} ms` : "N/A"}
                  </td>
                  <td>
                    {m.streaming.ttft_ms_avg !== null ? `${m.streaming.ttft_ms_avg.toFixed(0)} ms` : "—"} /{" "}
                    {m.streaming.tokens_per_sec_avg !== null ? `${m.streaming.tokens_per_sec_avg.toFixed(1)}` : "—"}
                  </td>
                  <td>
                    {m.token_usage.total}
                    {m.token_usage.estimated_count > 0 && <div className="muted small">est.</div>}
                  </td>
                  <td>{m.cost_known && m.estimated_cost !== null ? `${m.currency} ${m.estimated_cost.toFixed(5)}` : "Pricing unavailable"}</td>
                  <td>{m.cost_per_correct_answer !== null ? `${m.currency} ${m.cost_per_correct_answer.toFixed(5)}` : "N/A"}</td>
                  <td>
                    {m.error_rate === null ? "N/A" : `${(m.error_rate * 100).toFixed(1)}%`} ({m.reliability.total_retries} retries)
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {regression.data && (
        <section className="card">
          <h2>Regression check vs baseline</h2>
          {regression.data.any_regression && <ErrorBanner message="Performance regression detected compared to the baseline run." />}
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Model</th>
                  <th>Baseline Acc</th>
                  <th>Target Acc</th>
                  <th>Delta</th>
                  <th>Latency Delta</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {regression.data.comparisons.map((c) => (
                  <tr key={`${c.provider_type}:${c.model_id}`}>
                    <td>{c.model_id}</td>
                    <td>{c.baseline_accuracy !== null ? `${(c.baseline_accuracy * 100).toFixed(1)}%` : "N/A"}</td>
                    <td>{c.target_accuracy !== null ? `${(c.target_accuracy * 100).toFixed(1)}%` : "N/A"}</td>
                    <td>{c.accuracy_delta !== null ? `${(c.accuracy_delta * 100).toFixed(1)} pp` : "N/A"}</td>
                    <td>{c.latency_delta_ms !== null ? `${c.latency_delta_ms.toFixed(0)} ms` : "N/A"}</td>
                    <td><Status value={c.regression_detected ? "failed" : "completed"} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {analytics.data && analytics.data.paired_comparisons.length > 0 && (
        <section className="card">
          <h2>Paired statistical comparisons</h2>
          <p className="muted small">{analytics.data.note}</p>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Pair</th>
                  <th>Latency (Wilcoxon)</th>
                  <th>Accuracy (McNemar exact)</th>
                </tr>
              </thead>
              <tbody>
                {analytics.data.paired_comparisons.map((pair, idx) => (
                  <tr key={idx}>
                    <td><strong>{pair.model_a}</strong> vs <strong>{pair.model_b}</strong></td>
                    <td>
                      p={pair.latency_test.p_value !== null ? pair.latency_test.p_value.toFixed(4) : "N/A"} · n={pair.latency_test.sample_size}
                      {pair.latency_test.warning && <div className="muted small">{pair.latency_test.warning}</div>}
                    </td>
                    <td>
                      p={pair.accuracy_test.p_value !== null ? pair.accuracy_test.p_value.toFixed(4) : "N/A"} (b={pair.accuracy_test.b_only_first_passed}, c={pair.accuracy_test.c_only_second_passed})
                      {pair.accuracy_test.warning && <div className="muted small">{pair.accuracy_test.warning}</div>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <section className="card">
        <div className="table-actions">
          <h2>Per-test-case side-by-side inspection</h2>
          <div className="checkbox-row">
            <label className="checkbox-inline">
              <input type="checkbox" checked={onlyFailed} onChange={(e) => setOnlyFailed(e.target.checked)} />
              <span>Failed only</span>
            </label>
            <label className="checkbox-inline">
              <input type="checkbox" checked={onlyDisagreements} onChange={(e) => setOnlyDisagreements(e.target.checked)} />
              <span>Disagreements only</span>
            </label>
          </div>
        </div>
        {(cases.data?.cases || []).map((row) => (
          <div className="case-card" key={row.external_id}>
            <div className="case-header">
              <strong>{row.external_id}</strong>
              <span className="status">{row.category}</span>
              <span className="status">{row.evaluation_type}</span>
            </div>
            <p className="case-prompt"><strong>Prompt:</strong> {row.input}</p>
            <p className="case-expected"><strong>Expected:</strong> {row.expected_output || "—"}</p>
            <div className="case-outputs-grid">
              {row.outputs.map((out, idx) => {
                const modelMeta = cases.data?.models.find((m) => m.id === out.benchmark_model_id);
                const firstEval = out.evaluations[0];
                return (
                  <div className={`output-box ${out.success ? (firstEval?.passed === false ? "eval-fail" : "eval-pass") : "eval-fail"}`} key={idx}>
                    <div className="output-head">
                      <strong>{modelMeta?.display_name || out.benchmark_model_id}</strong>
                      <span>{out.latency_ms !== null ? `${out.latency_ms.toFixed(0)} ms` : "—"}</span>
                    </div>
                    {out.success ? (
                      <pre>{out.output_text}</pre>
                    ) : (
                      <p className="error">{out.error_type}: {out.error}</p>
                    )}
                    {out.evaluations.map((ev, eIdx) => (
                      <div className="muted small" key={eIdx}>
                        {ev.is_judge_based ? "[Judge] " : ""}
                        {ev.evaluation_type}: <strong>{ev.passed === null ? "N/A" : ev.passed ? "PASS" : "FAIL"}</strong>
                        {ev.score !== null ? ` (${ev.score.toFixed(2)})` : ""} — {ev.explanation}
                      </div>
                    ))}
                  </div>
                );
              })}
            </div>
          </div>
        ))}
        {!cases.isLoading && !(cases.data?.cases || []).length && <Empty text="No test cases match the current filters." />}
      </section>
    </Layout>
  );
}
