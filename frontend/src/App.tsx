import { useEffect, useState } from "react";
import type { ReactNode, FormEvent } from "react";
import { NavLink, Route, Routes, useNavigate, useParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BarChart3, Database, Gauge, LayoutDashboard, Play, Settings, Boxes } from "lucide-react";
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { api, ModelResult } from "./services/api";
import type { BenchmarkRun, Dataset } from "./types";

const nav = [
  { to: "/", label: "Overview", icon: LayoutDashboard },
  { to: "/models", label: "Models", icon: Boxes },
  { to: "/datasets", label: "Datasets", icon: Database },
  { to: "/run", label: "Run Benchmark", icon: Play },
];

function Layout({ children }: { children: ReactNode }) {
  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand"><Gauge size={22} /> Benchmark</div>
        <nav>{nav.map(({ to, label, icon: Icon }) =>
          <NavLink key={to} to={to} className={({ isActive }) => isActive ? "nav-link active" : "nav-link"}>
            <Icon size={18} /> {label}
          </NavLink>)}</nav>
      </aside>
      <main className="main">{children}</main>
    </div>
  );
}

function PageHeader({ title, subtitle }: { title: string; subtitle: string }) {
  return <header className="page-header"><div><h1>{title}</h1><p>{subtitle}</p></div></header>;
}

function Overview() {
  const benchmarks = useQuery({ queryKey: ["benchmarks"], queryFn: api.benchmarks });
  const datasets = useQuery({ queryKey: ["datasets"], queryFn: api.datasets });
  const runs = benchmarks.data || [];
  const chartData = runs.slice(0, 6).reverse().map((run) => ({
    name: run.id.slice(0, 6), cases: run.total_cases, failed: run.failed_cases,
  }));
  return (
    <Layout>
      <PageHeader title="Overview" subtitle="Monitor your LLM benchmark portfolio" />
      <div className="stats-grid">
        <Metric label="Benchmark runs" value={runs.length} />
        <Metric label="Datasets" value={datasets.data?.length || 0} />
        <Metric label="Test cases" value={(datasets.data || []).reduce((sum, d) => sum + d.test_case_count, 0)} />
        <Metric label="Active runs" value={runs.filter(r => r.status === "running" || r.status === "pending").length} />
      </div>
      {runs.some(r => r.is_demo) && <div className="demo-banner">DEMO DATA — synthetic results are clearly labeled and are not real provider benchmarks.</div>}
      <section className="card">
        <h2>Benchmark activity</h2>
        {chartData.length ? <ResponsiveContainer width="100%" height={260}>
          <BarChart data={chartData}><CartesianGrid strokeDasharray="3 3" /><XAxis dataKey="name" /><YAxis /><Tooltip /><Legend /><Bar dataKey="cases" fill="#4f46e5" name="Test cases" /><Bar dataKey="failed" fill="#ef4444" name="Failed" /></BarChart>
        </ResponsiveContainer> : <Empty text="Run a benchmark to populate activity." />}
      </section>
      <section className="card"><h2>Recent benchmark runs</h2>
        <div className="table-wrap"><table><thead><tr><th>Run</th><th>Status</th><th>Progress</th><th>Type</th></tr></thead><tbody>
          {runs.map(run => <tr key={run.id}><td>{run.id.slice(0, 8)}</td><td><Status value={run.status} /></td><td>{run.progress.toFixed(0)}%</td><td>{run.is_demo ? "DEMO" : "REAL"}</td></tr>)}
        </tbody></table></div>
      </section>
    </Layout>
  );
}

function Metric({ label, value }: { label: string; value: number }) {
  return <div className="metric-card"><span>{label}</span><strong>{value}</strong></div>;
}

function Status({ value }: { value: string }) {
  return <span className={`status ${value}`}>{value}</span>;
}

function ModelsPage() {
  const providers = useQuery({ queryKey: ["providers"], queryFn: api.providers });
  const [form, setForm] = useState({ name: "", provider_type: "openai", api_key: "", base_url: "" });
  const queryClient = useQueryClient();
  const mutation = useMutation({
    mutationFn: api.createProvider,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["providers"] }),
  });
  const validate = useMutation({ mutationFn: api.validateProvider });
  return <Layout><PageHeader title="Models & Providers" subtitle="Configure provider credentials securely" />
    <div className="two-column">
      <section className="card"><h2>Connected providers</h2>
        {(providers.data || []).map(p => <div className="provider-row" key={p.id}><div><strong>{p.name}</strong><p>{p.provider_type}</p></div><span className={p.configured ? "configured" : "missing"}>{p.configured ? "Configured" : "Missing key"}</span><button className="button secondary" onClick={() => validate.mutate(p.id)}>Validate</button></div>)}
        {validate.data && <p className={validate.data.valid ? "success" : "error"}>{validate.data.valid ? "Connection valid" : validate.data.error}</p>}
      </section>
      <section className="card"><h2>Add provider</h2>
        <form onSubmit={(event: FormEvent) => { event.preventDefault(); mutation.mutate(form); }}>
          <label>Provider name<input required value={form.name} onChange={e => setForm({...form, name: e.target.value})} /></label>
          <label>Type<select value={form.provider_type} onChange={e => setForm({...form, provider_type: e.target.value})}><option>openai</option><option>gemini</option><option>anthropic</option><option>groq</option><option>openai-compatible</option></select></label>
          <label>API key<input type="password" value={form.api_key} onChange={e => setForm({...form, api_key: e.target.value})} placeholder="Stored encrypted" /></label>
          {form.provider_type === "openai-compatible" && <label>Base URL<input value={form.base_url} onChange={e => setForm({...form, base_url: e.target.value})} /></label>}
          <button className="button" type="submit" disabled={mutation.isPending}>Save provider</button>
        </form>
      </section>
    </div>
  </Layout>;
}

function DatasetsPage() {
  const queryClient = useQueryClient();
  const datasets = useQuery({ queryKey: ["datasets"], queryFn: api.datasets });
  const [name, setName] = useState("");
  const [uploadId, setUploadId] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const create = useMutation({ mutationFn: (body: unknown) => api.createDataset(body), onSuccess: () => queryClient.invalidateQueries({ queryKey: ["datasets"] }) });
  const remove = useMutation({ mutationFn: api.deleteDataset, onSuccess: () => queryClient.invalidateQueries({ queryKey: ["datasets"] }) });
  async function upload(event: React.FormEvent) {
    event.preventDefault();
    if (!uploadId || !file) return;
    const form = new FormData();
    form.append("file", file);
    await fetch(`/api/v1/datasets/${uploadId}/upload`, { method: "POST", body: form });
    queryClient.invalidateQueries({ queryKey: ["datasets"] });
  }
  return <Layout><PageHeader title="Datasets" subtitle="Create, preview, and manage test datasets" />
    <div className="two-column">
      <section className="card"><h2>Dataset library</h2>
        {(datasets.data || []).map(dataset => <div className="dataset-row" key={dataset.id}><div><strong>{dataset.name}</strong><p>{dataset.test_case_count} cases · {dataset.categories.join(", ")}</p></div><button className="button danger" onClick={() => remove.mutate(dataset.id)}>Delete</button></div>)}
        {!datasets.data?.length && <Empty text="No datasets yet." />}
      </section>
      <section className="card"><h2>Create dataset</h2>
        <form onSubmit={e => { e.preventDefault(); create.mutate({ name, test_cases: [] }); setName(""); }}>
          <label>Name<input required value={name} onChange={e => setName(e.target.value)} /></label><button className="button" type="submit">Create</button>
        </form>
        <form className="upload-form" onSubmit={upload}>
          <label>Dataset<select value={uploadId} onChange={e => setUploadId(e.target.value)}><option value="">Select dataset</option>{(datasets.data || []).map(d => <option key={d.id} value={d.id}>{d.name}</option>)}</select></label>
          <label>CSV or JSONL<input type="file" accept=".csv,.jsonl" onChange={e => setFile(e.target.files?.[0] || null)} /></label>
          <button className="button secondary" type="submit">Upload</button>
        </form>
      </section>
    </div>
  </Layout>;
}

function RunPage() {
  const datasets = useQuery({ queryKey: ["datasets"], queryFn: api.datasets });
  const navigate = useNavigate();
  const [datasetId, setDatasetId] = useState("");
  const [modelId, setModelId] = useState("gpt-4o-mini");
  const [provider, setProvider] = useState("openai");
  const [repeat, setRepeat] = useState(1);
  const start = useMutation({
    mutationFn: api.startBenchmark,
    onSuccess: data => navigate(`/live/${data.id}`),
  });
  return <Layout><PageHeader title="Run Benchmark" subtitle="Compare models on the same dataset" />
    <section className="card form-card"><form onSubmit={e => { e.preventDefault(); if (!datasetId) return; start.mutate({ dataset_id: datasetId, models: [{ provider_type: provider, model_id: modelId, display_name: modelId }], temperature: 0.2, max_output_tokens: 1024, concurrency: 3, repeat_runs: repeat, evaluation_methods: ["exact_match"] }); }}>
      <label>Dataset<select required value={datasetId} onChange={e => setDatasetId(e.target.value)}><option value="">Select a dataset</option>{(datasets.data || []).map(d => <option key={d.id} value={d.id}>{d.name}</option>)}</select></label>
      <div className="form-grid"><label>Provider<select value={provider} onChange={e => setProvider(e.target.value)}><option>openai</option><option>gemini</option><option>anthropic</option><option>groq</option><option>openai-compatible</option></select></label><label>Model ID<input value={modelId} onChange={e => setModelId(e.target.value)} /></label></div>
      <div className="form-grid"><label>Temperature<input type="number" min="0" max="2" step=".1" defaultValue=".2" /></label><label>Repeat runs<input type="number" min="1" max="10" value={repeat} onChange={e => setRepeat(Number(e.target.value))} /></label></div>
      {start.error && <p className="error">{start.error.message}</p>}
      <button className="button" type="submit" disabled={start.isPending || !datasetId}>Start benchmark</button>
    </form></section>
  </Layout>;
}

function LivePage() {
  const { id } = useParams();
  const [tick, setTick] = useState(0);
  useEffect(() => { const timer = window.setInterval(() => setTick(v => v + 1), 1000); return () => window.clearInterval(timer); }, []);
  const run = useQuery({ queryKey: ["run", id, tick], queryFn: () => api.benchmark(id!), refetchOnWindowFocus: false });
  if (!run.data) return <Layout><PageHeader title="Live benchmark" subtitle="Loading status..." /></Layout>;
  const data = run.data as BenchmarkRun;
  return <Layout><PageHeader title="Live Benchmark" subtitle={data.is_demo ? "DEMO DATA — synthetic execution" : "Live provider execution"} />
    {data.is_demo && <div className="demo-banner">DEMO DATA — No provider API call is made.</div>}
    <section className="card"><div className="progress-head"><Status value={data.status} /><strong>{data.progress.toFixed(0)}%</strong></div><div className="progress"><div style={{ width: `${data.progress}%` }} /></div>
      <div className="stats-grid"><Metric label="Completed" value={data.completed_cases} /><Metric label="Failed" value={data.failed_cases} /><Metric label="Total" value={data.total_cases} /></div>
      {(data.status === "running" || data.status === "completed") && <button className="button" onClick={() => window.location.href = `/results/${id}`}>View comparison</button>}
    </section>
  </Layout>;
}

function ResultsPage() {
  const { id } = useParams();
  const results = useQuery({ queryKey: ["results", id], queryFn: () => api.results(id!), enabled: !!id });
  const chartData = (results.data?.models || []).map((m: ModelResult) => ({
    name: m.display_name, accuracy: m.accuracy ? m.accuracy * 100 : 0, latency: m.latency.average || 0,
  }));
  function exportResults(type: "csv" | "json") {
    const models = results.data?.models || [];
    const content = type === "json" ? JSON.stringify(results.data, null, 2) : ["model,accuracy,average_latency_ms,estimated_cost,error_rate", ...models.map(m => `${m.display_name},${m.accuracy ?? ""},${m.latency.average ?? ""},${m.estimated_cost},${m.error_rate ?? ""}`)].join("\n");
    const blob = new Blob([content], { type: type === "json" ? "application/json" : "text/csv" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a"); anchor.href = url; anchor.download = `benchmark-${id}.${type}`; anchor.click(); URL.revokeObjectURL(url);
  }
  return <Layout><PageHeader title="Results Comparison" subtitle={results.data?.is_demo ? "DEMO DATA — synthetic benchmark results" : "Real benchmark results"} />
    {results.data?.is_demo && <div className="demo-banner">DEMO DATA — Do not interpret these values as real model performance.</div>}
    <section className="card"><h2>Accuracy and latency</h2><ResponsiveContainer width="100%" height={280}><BarChart data={chartData}><CartesianGrid strokeDasharray="3 3" /><XAxis dataKey="name" /><YAxis /><Tooltip /><Legend /><Bar dataKey="accuracy" fill="#4f46e5" name="Accuracy %" /><Bar dataKey="latency" fill="#06b6d4" name="Avg latency ms" /></BarChart></ResponsiveContainer></section>
    <section className="card"><div className="table-actions"><h2>Comparison table</h2><div><button className="button secondary" onClick={() => exportResults("csv")}>Export CSV</button><button className="button secondary" onClick={() => exportResults("json")}>Export JSON</button></div></div>
      <div className="table-wrap"><table><thead><tr><th>Model</th><th>Accuracy</th><th>Avg latency</th><th>P95</th><th>Tokens</th><th>Est. cost</th><th>Error rate</th></tr></thead><tbody>
        {(results.data?.models || []).map((m: ModelResult) => <tr key={m.model_id}><td>{m.display_name}</td><td>{m.accuracy === null ? "N/A" : `${(m.accuracy * 100).toFixed(1)}%`}</td><td>{m.latency.average?.toFixed(0) || "N/A"} ms</td><td>{m.latency.p95?.toFixed(0) || "N/A"} ms</td><td>{m.token_usage.total}</td><td>${m.estimated_cost.toFixed(4)}</td><td>{m.error_rate === null ? "N/A" : `${(m.error_rate * 100).toFixed(1)}%`}</td></tr>)}
      </tbody></table></div>
    </section>
  </Layout>;
}

function Empty({ text }: { text: string }) { return <div className="empty">{text}</div>; }

export default function App() {
  return <Routes>
    <Route path="/" element={<Overview />} />
    <Route path="/models" element={<ModelsPage />} />
    <Route path="/datasets" element={<DatasetsPage />} />
    <Route path="/run" element={<RunPage />} />
    <Route path="/live/:id" element={<LivePage />} />
    <Route path="/results/:id" element={<ResultsPage />} />
  </Routes>;
}
