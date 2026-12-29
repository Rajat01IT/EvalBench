import { useEffect, useState } from "react";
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
  Award,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  DollarSign,
  Eye,
  Gauge,
  ShieldCheck,
  Sparkles,
  Zap,
} from "lucide-react";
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
import { useAuth } from "../context/AuthContext";
import { useToast } from "../context/ToastContext";
import { api, escapeCsvCell } from "../services/api";
import type { ModelResult } from "../types";

const TERMINAL = new Set(["completed", "completed_with_errors", "failed", "cancelled"]);
const VIEWED_RESULTS_PREFIX = "evalbench_viewed_results_";

type GoalKey = "quality" | "speed" | "cost" | "overall";

const GOALS: Array<{ key: GoalKey; title: string; desc: string; icon: typeof Award; hint: string }> = [
  {
    key: "quality",
    title: "AI response quality",
    desc: "Prioritize accuracy and correct answers with deterministic settings (Temperature 0).",
    icon: Award,
    hint: "Sets Temperature = 0 for reproducible answers.",
  },
  {
    key: "speed",
    title: "Response speed",
    desc: "Measure how quickly each model starts replying (TTFT) and finishes answering.",
    icon: Zap,
    hint: "Enables streaming to capture Time to First Token.",
  },
  {
    key: "cost",
    title: "API cost",
    desc: "Find the most economical model per request and per correct answer.",
    icon: DollarSign,
    hint: "Sets concise Max Output Tokens (256).",
  },
  {
    key: "overall",
    title: "Overall performance",
    desc: "Balance quality, speed, reliability, and cost in one fair comparison.",
    icon: Gauge,
    hint: "Balanced defaults across all metrics.",
  },
];

interface SelectedModelRow {
  provider_id: string;
  provider_type: string;
  model_id: string;
  display_name: string;
}

export function NewBenchmarkPage() {
  const navigate = useNavigate();
  const toast = useToast();
  const datasets = useQuery({ queryKey: ["datasets"], queryFn: api.datasets });
  const providers = useQuery({ queryKey: ["providers"], queryFn: api.providers });
  const catalog = useQuery({ queryKey: ["models"], queryFn: api.models });
  const prompts = useQuery({ queryKey: ["prompts"], queryFn: api.prompts });
  const runs = useQuery({ queryKey: ["benchmarks"], queryFn: api.benchmarks });
  const pricing = useQuery({ queryKey: ["pricing"], queryFn: api.pricing });

  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [goal, setGoal] = useState<GoalKey>("overall");
  const [name, setName] = useState("");
  const [datasetId, setDatasetId] = useState("");
  const [showPreview, setShowPreview] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(false);

  const [temperature, setTemperature] = useState(0.2);
  const [maxTokens, setMaxTokens] = useState(512);
  const [concurrency, setConcurrency] = useState(3);
  const [repeatRuns, setRepeatRuns] = useState(1);
  const [maxRetries, setMaxRetries] = useState(2);
  const [stream, setStream] = useState(false);
  const [isDemo, setIsDemo] = useState(true);
  const [confirmPaid, setConfirmPaid] = useState(false);
  const [promptId, setPromptId] = useState("");
  const [baselineRunId, setBaselineRunId] = useState("");
  const [extraEvalMethods, setExtraEvalMethods] = useState<string[]>([]);
  const [discoveredByProvider, setDiscoveredByProvider] = useState<Record<string, string[]>>({});
  const [selectedModels, setSelectedModels] = useState<SelectedModelRow[]>([
    { provider_id: "", provider_type: "openai", model_id: "gpt-4o-mini", display_name: "GPT-4o mini" },
    { provider_id: "", provider_type: "gemini", model_id: "gemini-2.5-flash", display_name: "Gemini 2.5 Flash" },
  ]);

  const previewQuery = useQuery({
    queryKey: ["dataset", datasetId],
    queryFn: () => api.dataset(datasetId),
    enabled: !!datasetId && showPreview,
  });

  const start = useMutation({
    mutationFn: api.startBenchmark,
    onSuccess: (data) => {
      toast.success(data.is_demo ? "Demo comparison started (no API charges)." : "Real benchmark started.");
      navigate(`/live/${data.id}`);
    },
    onError: (err: Error) => toast.error(err.message),
  });

  function applyGoal(nextGoal: GoalKey) {
    setGoal(nextGoal);
    if (nextGoal === "quality") {
      setTemperature(0.0);
      setStream(false);
      setMaxTokens(512);
    } else if (nextGoal === "speed") {
      setTemperature(0.2);
      setStream(true);
      setMaxTokens(256);
    } else if (nextGoal === "cost") {
      setTemperature(0.0);
      setStream(false);
      setMaxTokens(256);
    } else {
      setTemperature(0.2);
      setStream(false);
      setMaxTokens(512);
    }
  }

  function updateModel(idx: number, patch: Partial<SelectedModelRow>) {
    setSelectedModels((rows) => rows.map((row, i) => (i === idx ? { ...row, ...patch } : row)));
  }

  async function ensureModelsLoaded(providerId: string) {
    if (!providerId || discoveredByProvider[providerId]) return;
    try {
      const res = await api.discoverProviderModels(providerId);
      setDiscoveredByProvider((prev) => ({ ...prev, [providerId]: res.models }));
    } catch {
      // Fall back to curated catalog silently
    }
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

  const availableModelsFor = (row: SelectedModelRow) =>
    (row.provider_id && discoveredByProvider[row.provider_id]?.length
      ? discoveredByProvider[row.provider_id]
      : catalog.data?.find((c) => c.provider_type === row.provider_type)?.models) || [];

  const chosenDataset = (datasets.data || []).find((d) => d.id === datasetId);
  const totalRequests = (chosenDataset?.test_case_count || 0) * selectedModels.length * repeatRuns;
  const estTokensRough = totalRequests * Math.min(maxTokens, 160);
  const pricedCount = selectedModels.filter((m) =>
    (pricing.data || []).some((pr) => pr.provider_type === m.provider_type && pr.model_id === m.model_id),
  ).length;

  function canProceedFromStep(s: number): boolean {
    if (s === 2) return selectedModels.length > 0 && selectedModels.every((m) => m.model_id.trim().length > 0);
    if (s === 3) return !!datasetId;
    return true;
  }

  function submitRun() {
    if (!datasetId || selectedModels.length === 0) return;
    if (!isDemo && !confirmPaid) {
      toast.error("Please confirm before sending real (potentially billable) API requests.");
      return;
    }
    start.mutate({
      name: name.trim() || `${GOALS.find((g) => g.key === goal)?.title || "Comparison"} (${selectedModels.length} models)`,
      dataset_id: datasetId,
      models: selectedModels.map((m) => ({
        provider_id: m.provider_id || null,
        provider_type: m.provider_type,
        model_id: m.model_id.trim(),
        display_name: (m.display_name || m.model_id).trim(),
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
  }

  const stepsMeta = [
    { num: 1 as const, label: "1. Goal" },
    { num: 2 as const, label: "2. AI Models" },
    { num: 3 as const, label: "3. Questions" },
    { num: 4 as const, label: "4. Review & Run" },
  ];

  return (
    <Layout>
      <PageHeader
        title="Compare AI Models"
        subtitle="Follow this simple 4-step wizard to run a fair, side-by-side comparison"
      />

      <div className="wizard-steps" role="tablist" aria-label="Benchmark wizard steps">
        {stepsMeta.map((item) => {
          const active = step === item.num;
          const completed = step > item.num;
          return (
            <button
              key={item.num}
              type="button"
              role="tab"
              aria-selected={active}
              className={`wizard-step ${active ? "active" : ""} ${completed ? "done" : ""}`}
              onClick={() => {
                if (item.num < step || canProceedFromStep(step)) setStep(item.num);
              }}
            >
              <span className="wizard-dot">{completed ? <Check size={14} /> : item.num}</span>
              <span>{item.label}</span>
            </button>
          );
        })}
      </div>

      <section className="card form-card">
        {start.error && <ErrorBanner message={(start.error as Error).message} />}

        {step === 1 && (
          <div className="wizard-panel">
            <h2>What do you want to compare?</h2>
            <p className="muted small" style={{ marginTop: -8, marginBottom: 14 }}>
              Choosing a focus applies beginner-friendly defaults—you can customize everything on Step 4.
            </p>
            <div className="goal-grid">
              {GOALS.map(({ key, title, desc, icon: Icon, hint }) => (
                <button
                  key={key}
                  type="button"
                  className={`goal-card ${goal === key ? "selected" : ""}`}
                  onClick={() => applyGoal(key)}
                >
                  <div className="goal-icon"><Icon size={20} /></div>
                  <strong>{title}</strong>
                  <p>{desc}</p>
                  <span className="goal-hint">{hint}</span>
                </button>
              ))}
            </div>
            <label style={{ marginTop: 16 }}>
              Give this comparison a name (optional)
              <input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Support Assistant Model Test" />
            </label>
          </div>
        )}

        {step === 2 && (
          <div className="wizard-panel">
            <div className="table-actions">
              <div>
                <h2>Select AI providers & models ({selectedModels.length})</h2>
                <p className="muted small">Compare 2 or more models to see clear side-by-side winners.</p>
              </div>
              <button type="button" className="button secondary small" onClick={addModelRow} disabled={selectedModels.length >= 10}>
                + Add model
              </button>
            </div>

            <div className="mode-toggle-box">
              <label className="checkbox-inline">
                <input
                  type="checkbox"
                  checked={isDemo}
                  onChange={(e) => {
                    setIsDemo(e.target.checked);
                    setConfirmPaid(false);
                  }}
                />
                <span>
                  <strong>Demo Mode</strong> — use clearly labeled sample outputs (zero API keys or charges)
                </span>
              </label>
            </div>

            {!isDemo && !(providers.data || []).length && (
              <div className="empty-inline">
                <p>No AI providers connected yet. Connect your first provider to run real benchmarks.</p>
                <Link className="button secondary small" to="/providers">Connect AI Provider</Link>
              </div>
            )}

            <div style={{ display: "flex", flexDirection: "column", gap: 10, marginTop: 12 }}>
              {selectedModels.map((row, idx) => (
                <div className="model-config-row" key={idx}>
                  <label>
                    Provider
                    <select
                      value={row.provider_id ? `id:${row.provider_id}` : `type:${row.provider_type}`}
                      onChange={(e) => {
                        const val = e.target.value;
                        if (val.startsWith("id:")) {
                          const pid = val.slice(3);
                          const p = (providers.data || []).find((item) => item.id === pid);
                          if (p) {
                            updateModel(idx, { provider_id: p.id, provider_type: p.provider_type });
                            void ensureModelsLoaded(p.id);
                          }
                        } else {
                          updateModel(idx, { provider_id: "", provider_type: val.slice(5) });
                        }
                      }}
                    >
                      {(providers.data || []).length > 0 && (
                        <optgroup label="Your connected AI keys">
                          {(providers.data || []).map((p) => (
                            <option key={p.id} value={`id:${p.id}`}>{p.name} ({p.provider_type})</option>
                          ))}
                        </optgroup>
                      )}
                      <optgroup label="Provider types (Demo / unconfigured)">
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
                      list={`wiz-models-${idx}`}
                      value={row.model_id}
                      onChange={(e) => updateModel(idx, { model_id: e.target.value, display_name: e.target.value })}
                    />
                    <datalist id={`wiz-models-${idx}`}>
                      {availableModelsFor(row).map((m) => (
                        <option key={m} value={m} />
                      ))}
                    </datalist>
                  </label>
                  <label>
                    Label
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
          </div>
        )}

        {step === 3 && (
          <div className="wizard-panel">
            <div className="table-actions">
              <div>
                <h2>Select your question set</h2>
                <p className="muted small">Every selected model will answer the exact same questions.</p>
              </div>
              <Link className="button secondary small" to="/datasets">Upload / create questions</Link>
            </div>

            {datasets.isLoading ? (
              <p className="muted">Loading question sets...</p>
            ) : (datasets.data || []).length ? (
              <div className="dataset-picker-grid">
                {(datasets.data || []).map((d) => {
                  const selected = datasetId === d.id;
                  return (
                    <button
                      type="button"
                      key={d.id}
                      className={`dataset-pick-card ${selected ? "selected" : ""}`}
                      onClick={() => setDatasetId(d.id)}
                    >
                      <div className="pick-head">
                        <strong>{d.name}</strong>
                        <span className="status">{d.is_public_demo ? "SAMPLE" : `v${d.version}`}</span>
                      </div>
                      <p>{d.description || `${d.test_case_count} questions across ${d.categories.join(", ") || "general"}.`}</p>
                      <span className="muted small">{d.test_case_count} questions · {d.source_format.toUpperCase()}</span>
                    </button>
                  );
                })}
              </div>
            ) : (
              <Empty
                title="No question sets yet"
                text="Create a question set or upload a CSV/JSON/JSONL file to continue."
                action={<Link className="button small" to="/datasets">Go to Question Sets</Link>}
              />
            )}

            {datasetId && (
              <div style={{ marginTop: 14 }}>
                <button type="button" className="button secondary small" onClick={() => setShowPreview((v) => !v)}>
                  <Eye size={14} /> {showPreview ? "Hide question preview" : "Preview questions"}
                </button>
                {showPreview && previewQuery.data?.test_cases && (
                  <div className="table-wrap" style={{ marginTop: 10 }}>
                    <table>
                      <thead>
                        <tr><th>ID</th><th>Category</th><th>Question</th><th>Expected</th></tr>
                      </thead>
                      <tbody>
                        {previewQuery.data.test_cases.slice(0, 10).map((tc) => (
                          <tr key={tc.case_id || tc.id}>
                            <td><code>{tc.id}</code></td>
                            <td>{tc.category}</td>
                            <td>{tc.input}</td>
                            <td>{tc.expected_output || "—"}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {step === 4 && (
          <div className="wizard-panel">
            <h2>Review & run your comparison</h2>
            <p className="muted small" style={{ marginTop: -8, marginBottom: 14 }}>
              Double-check everything before starting.
            </p>

            {isDemo ? (
              <DemoBanner text="DEMO MODE ENABLED — Uses synthetic sample outputs. Zero API calls and zero cost." />
            ) : (
              <div className="error-banner" role="alert">
                REAL API MODE — Running this test will send {totalRequests} live request(s) to your connected provider APIs and may incur charges.
              </div>
            )}

            <div className="review-grid">
              <div className="review-item">
                <span>Comparison goal</span>
                <strong>{GOALS.find((g) => g.key === goal)?.title}</strong>
              </div>
              <div className="review-item">
                <span>Selected models</span>
                <strong>{selectedModels.map((m) => m.display_name || m.model_id).join(", ")}</strong>
              </div>
              <div className="review-item">
                <span>Question set</span>
                <strong>{chosenDataset?.name || "—"} ({chosenDataset?.test_case_count || 0} questions)</strong>
              </div>
              <div className="review-item">
                <span>Total API requests</span>
                <strong>{totalRequests} ({repeatRuns}× per question)</strong>
              </div>
              <div className="review-item">
                <span>Estimated volume <InfoTooltip term="tokens" /></span>
                <strong>~{estTokensRough.toLocaleString()} tokens (rough ceiling depends on reply length)</strong>
              </div>
              <div className="review-item">
                <span>Pricing availability <InfoTooltip term="cost_per_request" /></span>
                <strong>{pricedCount}/{selectedModels.length} model(s) have sourced pricing</strong>
              </div>
            </div>

            <div style={{ marginTop: 14 }}>
              <button type="button" className="link-button" style={{ marginTop: 0 }} onClick={() => setShowAdvanced((v) => !v)}>
                {showAdvanced ? "Hide advanced settings" : "Show advanced settings (Temperature, Tokens, Retries, Evaluators)"}
              </button>

              {showAdvanced && (
                <div className="section-box" style={{ marginTop: 10 }}>
                  <div className="form-grid">
                    <label>
                      Temperature ({temperature.toFixed(1)})
                      <input type="number" min="0" max="2" step="0.1" value={temperature} onChange={(e) => setTemperature(Number(e.target.value))} />
                    </label>
                    <label>
                      Max output tokens <InfoTooltip term="output_tokens" />
                      <input type="number" min="1" max="32768" value={maxTokens} onChange={(e) => setMaxTokens(Number(e.target.value))} />
                    </label>
                    <label>
                      Concurrency
                      <input type="number" min="1" max="20" value={concurrency} onChange={(e) => setConcurrency(Number(e.target.value))} />
                    </label>
                    <label>
                      Repeat runs <InfoTooltip term="consistency" />
                      <input type="number" min="1" max="10" value={repeatRuns} onChange={(e) => setRepeatRuns(Number(e.target.value))} />
                    </label>
                    <label>
                      Max retries (429/5xx)
                      <input type="number" min="0" max="5" value={maxRetries} onChange={(e) => setMaxRetries(Number(e.target.value))} />
                    </label>
                    <label>
                      Prompt template (optional)
                      <select value={promptId} onChange={(e) => setPromptId(e.target.value)}>
                        <option value="">Raw question text</option>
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
                  <label className="checkbox-inline">
                    <input type="checkbox" checked={stream} onChange={(e) => setStream(e.target.checked)} />
                    <span>Enable streaming (measure Time to First Token & tokens/sec)</span>
                  </label>
                  <div className="checkbox-row">
                    {["exact_match", "contains", "keyword_match", "json_validation", "numeric_tolerance"].map((m) => (
                      <label className="checkbox-inline" key={m}>
                        <input type="checkbox" checked={extraEvalMethods.includes(m)} onChange={() => toggleEval(m)} />
                        <span>{m}</span>
                      </label>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {!isDemo && (
              <label className="confirm-paid-box">
                <input type="checkbox" checked={confirmPaid} onChange={(e) => setConfirmPaid(e.target.checked)} />
                <span>I understand this will call real external AI APIs ({totalRequests} requests) and may incur usage charges on my provider accounts.</span>
              </label>
            )}
          </div>
        )}

        <div className="wizard-footer">
          <button
            type="button"
            className="button secondary"
            onClick={() => setStep((s) => (s > 1 ? ((s - 1) as 1 | 2 | 3 | 4) : s))}
            disabled={step === 1}
          >
            <ChevronLeft size={16} /> Back
          </button>

          {step < 4 ? (
            <button
              type="button"
              className="button"
              onClick={() => {
                if (!canProceedFromStep(step)) {
                  toast.info(step === 3 ? "Please select a question set to continue." : "Please add at least one valid model.");
                  return;
                }
                setStep((s) => (s < 4 ? ((s + 1) as 1 | 2 | 3 | 4) : s));
              }}
            >
              Next <ChevronRight size={16} />
            </button>
          ) : (
            <button
              type="button"
              className="button"
              onClick={submitRun}
              disabled={start.isPending || (!isDemo && !confirmPaid)}
            >
              <Sparkles size={15} /> {start.isPending ? "Starting..." : isDemo ? "Start Demo Benchmark" : "Confirm & Run Real Benchmark"}
            </button>
          )}
        </div>
      </section>
    </Layout>
  );
}

export function LiveBenchmarkPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const toast = useToast();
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
      toast.info("Benchmark cancelled.");
    },
    onError: (err: Error) => toast.error(err.message),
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
        <PageHeader title="Live Benchmark" subtitle="Loading benchmark progress..." />
      </Layout>
    );
  }

  const data = run.data;
  const isTerminal = TERMINAL.has(data.status);

  return (
    <Layout>
      <PageHeader
        title={data.name || "Live Benchmark"}
        subtitle={data.is_demo ? "DEMO DATA — running simulated sample comparison" : "Live execution across connected AI providers"}
        actions={
          <div className="row-actions">
            {!isTerminal && (
              <button className="button danger" onClick={() => cancel.mutate()} disabled={cancel.isPending}>
                {cancel.isPending ? "Cancelling..." : "Cancel run"}
              </button>
            )}
            <button className="button" onClick={() => navigate(`/results/${id}`)}>
              View comparison results
            </button>
          </div>
        }
      />
      {data.is_demo && <DemoBanner text="DEMO DATA — No external provider API calls are made during this run." />}
      {data.error_message && <ErrorBanner message={data.error_message} />}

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
          <Metric label="Total requests" value={data.total_cases} />
          <Metric label="Models" value={data.models?.length || 0} />
        </div>
      </section>

      <section className="card">
        <h2>Model-by-model progress</h2>
        <div className="table-wrap">
          <table>
            <thead>
              <tr><th>Model</th><th>Provider</th><th>Status</th><th>Completed</th><th>Failed</th></tr>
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

function getModelBadges(m: ModelResult, all: ModelResult[]): { strengths: string[]; weaknesses: string[] } {
  const strengths: string[] = [];
  const weaknesses: string[] = [];
  if (all.length < 2) return { strengths, weaknesses };

  const accs = all.map((x) => x.accuracy).filter((v): v is number => v !== null);
  if (m.accuracy !== null && accs.length > 1) {
    const maxA = Math.max(...accs);
    const minA = Math.min(...accs);
    if (m.accuracy === maxA && maxA > minA) strengths.push("Highest accuracy");
    else if (m.accuracy === minA && maxA > minA) weaknesses.push("Lower accuracy");
  }

  const lats = all.map((x) => x.latency.average).filter((v): v is number => v !== null);
  if (m.latency.average !== null && lats.length > 1) {
    const minL = Math.min(...lats);
    const maxL = Math.max(...lats);
    if (m.latency.average === minL && maxL > minL) strengths.push("Fastest response");
    else if (m.latency.average === maxL && maxL > minL) weaknesses.push("Slowest response");
  }

  const costs = all.filter((x) => x.cost_known && x.estimated_cost !== null).map((x) => x.estimated_cost as number);
  if (m.cost_known && m.estimated_cost !== null && costs.length > 1) {
    const minC = Math.min(...costs);
    const maxC = Math.max(...costs);
    if (m.estimated_cost === minC && maxC > minC) strengths.push("Lowest cost");
    else if (m.estimated_cost === maxC && maxC > minC) weaknesses.push("Highest cost");
  }

  if (m.success_rate === 1.0) strengths.push("100% reliable");
  else if (m.error_rate !== null && m.error_rate > 0.2) weaknesses.push("High error rate");

  return { strengths, weaknesses };
}

export function ResultsPage() {
  const { id } = useParams();
  const { user } = useAuth();
  const toast = useToast();
  const [onlyFailed, setOnlyFailed] = useState(false);
  const [onlyDisagreements, setOnlyDisagreements] = useState(false);
  const [showMethod, setShowMethod] = useState(false);

  useEffect(() => {
    try {
      window.localStorage.setItem(`${VIEWED_RESULTS_PREFIX}${user?.id || "anon"}`, "true");
    } catch {
      // ignore
    }
  }, [user?.id, id]);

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
        <PageHeader title="Comparison Results" subtitle="Error loading results" />
        <ErrorBanner message={(results.error as Error).message} />
      </Layout>
    );
  }

  const models = results.data?.models || [];
  const accuracyModels = models.filter((m) => m.accuracy !== null);
  const latencyModels = models.filter((m) => m.latency.average !== null);
  const costModels = models.filter((m) => m.cost_known && m.estimated_cost !== null);
  const relModels = models.filter((m) => m.success_rate !== null);

  const bestQuality = accuracyModels.length ? [...accuracyModels].sort((a, b) => (b.accuracy || 0) - (a.accuracy || 0))[0] : null;
  const fastest = latencyModels.length ? [...latencyModels].sort((a, b) => (a.latency.average || 0) - (b.latency.average || 0))[0] : null;
  const cheapest = costModels.length ? [...costModels].sort((a, b) => (a.estimated_cost || 0) - (b.estimated_cost || 0))[0] : null;
  const mostReliable = relModels.length ? [...relModels].sort((a, b) => (b.success_rate || 0) - (a.success_rate || 0))[0] : null;

  const accuracyData = accuracyModels.map((m) => ({ name: m.display_name, accuracy: Number(((m.accuracy || 0) * 100).toFixed(2)) }));
  const latencyData = latencyModels.map((m) => ({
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
    toast.success(`Exported ${type.toUpperCase()} report.`);
  }

  return (
    <Layout>
      <PageHeader
        title={results.data?.name || "Model Comparison Results"}
        subtitle={results.data?.is_demo ? "DEMO DATA — synthetic benchmark results (not real provider quality)" : `Real database-backed results · ${results.data?.dataset_name || ""}`}
        actions={
          <div className="row-actions">
            <button className="button secondary" onClick={() => exportResults("csv")}>Export CSV</button>
            <button className="button secondary" onClick={() => exportResults("json")}>Export JSON</button>
            <Link className="button secondary" to={`/live/${id}`}>Live status</Link>
          </div>
        }
      />

      {results.data?.is_demo && <DemoBanner text="DEMO DATA — Do not interpret these sample metrics as real model performance." />}

      {models.length > 0 && (
        <div className="winner-grid">
          <div className="winner-card">
            <div className="winner-label"><Award size={16} /> Best quality <InfoTooltip term="accuracy" /></div>
            <strong>{bestQuality ? bestQuality.display_name : "No data"}</strong>
            <span>{bestQuality && bestQuality.accuracy !== null ? `${(bestQuality.accuracy * 100).toFixed(1)}% accuracy` : "No graded answers"}</span>
          </div>
          <div className="winner-card">
            <div className="winner-label"><Clock size={16} /> Fastest response <InfoTooltip term="avg_response_time" /></div>
            <strong>{fastest ? fastest.display_name : "No data"}</strong>
            <span>{fastest && fastest.latency.average !== null ? `${fastest.latency.average.toFixed(0)} ms average` : "No latencies recorded"}</span>
          </div>
          <div className="winner-card">
            <div className="winner-label"><DollarSign size={16} /> Lowest cost <InfoTooltip term="cost_per_request" /></div>
            <strong>{cheapest ? cheapest.display_name : "Pricing unavailable"}</strong>
            <span>{cheapest && cheapest.estimated_cost !== null ? `${cheapest.currency} ${cheapest.estimated_cost.toFixed(5)} total` : "Add verified pricing"}</span>
          </div>
          <div className="winner-card">
            <div className="winner-label"><ShieldCheck size={16} /> Best reliability <InfoTooltip term="reliability" /></div>
            <strong>{mostReliable ? mostReliable.display_name : "No data"}</strong>
            <span>{mostReliable && mostReliable.success_rate !== null ? `${(mostReliable.success_rate * 100).toFixed(1)}% success rate` : "No requests completed"}</span>
          </div>
        </div>
      )}

      <div className="two-column">
        <section className="card">
          <h2>Quality Score (Accuracy %) <InfoTooltip term="accuracy" /></h2>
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
          <h2>Response Time (ms) <InfoTooltip term="p95" /></h2>
          {latencyData.length ? (
            <ResponsiveContainer width="100%" height={260}>
              <BarChart data={latencyData}>
                <CartesianGrid strokeDasharray="3 3" />
                <XAxis dataKey="name" />
                <YAxis unit="ms" />
                <Tooltip />
                <Legend />
                <Bar dataKey="avg" fill="#06b6d4" name="Average (ms)" />
                <Bar dataKey="p95" fill="#0f766e" name="P95 (ms)" />
              </BarChart>
            </ResponsiveContainer>
          ) : (
            <Empty text="No successful request latencies recorded." />
          )}
        </section>
      </div>

      <section className="card">
        <div className="table-actions">
          <h2>Model comparison table & takeaways</h2>
          <button type="button" className="link-button" style={{ marginTop: 0 }} onClick={() => setShowMethod((v) => !v)}>
            {showMethod ? "Hide scoring methodology" : "How are rankings calculated?"}
          </button>
        </div>

        {showMethod && (
          <div className="section-box" style={{ marginBottom: 12 }}>
            <p className="muted small" style={{ margin: 0 }}>
              <strong>Quality</strong> uses deterministic evaluators (exact match, numeric tolerance, JSON schema/keys, keyword match, contains) divided by valid non-failed answers, with 95% Wilson score confidence intervals. <strong>Speed</strong> measures successful API calls only (avg, P50, P95). <strong>Cost</strong> uses sourced token pricing from your Pricing catalog; unpriced models show <em>Pricing unavailable</em>. <strong>Reliability</strong> is successful responses ÷ total requests. Small samples (&lt;30 questions) should not be treated as proof of permanent superiority.
            </p>
          </div>
        )}

        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Model</th>
                <th>Strengths & Weaknesses</th>
                <th>Accuracy <InfoTooltip term="accuracy" /></th>
                <th>Avg / P95 <InfoTooltip term="p95" /></th>
                <th>TTFT / Tok/s <InfoTooltip term="throughput" /></th>
                <th>Tokens <InfoTooltip term="tokens" /></th>
                <th>Cost / Correct <InfoTooltip term="cost_per_correct" /></th>
                <th>Reliability <InfoTooltip term="reliability" /></th>
              </tr>
            </thead>
            <tbody>
              {models.map((m: ModelResult) => {
                const { strengths, weaknesses } = getModelBadges(m, models);
                return (
                  <tr key={m.benchmark_model_id}>
                    <td>
                      <strong>{m.display_name}</strong>
                      <div className="muted small">{m.provider_type} · {m.model_id}</div>
                    </td>
                    <td>
                      <div className="badge-stack">
                        {strengths.map((s) => <span className="status completed" key={s}>{s}</span>)}
                        {weaknesses.map((w) => <span className="status failed" key={w}>{w}</span>)}
                        {!strengths.length && !weaknesses.length && <span className="muted small">—</span>}
                      </div>
                    </td>
                    <td>
                      {m.accuracy === null ? "N/A" : `${(m.accuracy * 100).toFixed(1)}%`}
                      {m.accuracy_ci.low !== null && m.accuracy_ci.high !== null && (
                        <div className="muted small">95% CI [{(m.accuracy_ci.low * 100).toFixed(1)}%, {(m.accuracy_ci.high * 100).toFixed(1)}%]</div>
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
                    <td>
                      {m.cost_known && m.estimated_cost !== null ? `${m.currency} ${m.estimated_cost.toFixed(5)}` : "Pricing unavailable"}
                      {m.cost_per_correct_answer !== null && (
                        <div className="muted small">{m.currency} {m.cost_per_correct_answer.toFixed(5)} / pass</div>
                      )}
                    </td>
                    <td>
                      {m.success_rate === null ? "N/A" : `${(m.success_rate * 100).toFixed(1)}%`}
                      <div className="muted small">{m.reliability.total_retries} retries</div>
                    </td>
                  </tr>
                );
              })}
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
                <tr><th>Model</th><th>Baseline Acc</th><th>Target Acc</th><th>Delta</th><th>Latency Delta</th><th>Status</th></tr>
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
          <h2>Statistical significance checks <InfoTooltip term="statistical_significance" /></h2>
          <p className="muted small">{analytics.data.note}</p>
          <div className="table-wrap">
            <table>
              <thead>
                <tr><th>Pair</th><th>Speed difference (Wilcoxon)</th><th>Accuracy difference (McNemar)</th></tr>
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
          <h2>Side-by-side actual responses</h2>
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
            <p className="case-prompt"><strong>Question:</strong> {row.input}</p>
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
