import { useState } from "react";
import type { FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import {
  DemoBanner,
  Empty,
  ErrorBanner,
  Layout,
  PageHeader,
  SuccessBanner,
} from "../components/Layout";
import { api } from "../services/api";
import type { ProviderConfig, ProviderTestResult } from "../types";

export function ProvidersPage() {
  const queryClient = useQueryClient();
  const providers = useQuery({ queryKey: ["providers"], queryFn: api.providers });
  const catalog = useQuery({ queryKey: ["models"], queryFn: api.models });
  const [form, setForm] = useState({ name: "", provider_type: "openai", api_key: "", base_url: "" });
  const [feedback, setFeedback] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  const [validationMap, setValidationMap] = useState<Record<string, { valid: boolean; error: string | null }>>({});
  const [validatingId, setValidatingId] = useState<string | null>(null);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editForm, setEditForm] = useState({ name: "", api_key: "", base_url: "" });

  const [discoveredModels, setDiscoveredModels] = useState<Record<string, string[]>>({});
  const [discoveringId, setDiscoveringId] = useState<string | null>(null);
  const [selectedTestModel, setSelectedTestModel] = useState<Record<string, string>>({});
  const [testPrompt, setTestPrompt] = useState<Record<string, string>>({});
  const [testingId, setTestingId] = useState<string | null>(null);
  const [testResults, setTestResults] = useState<Record<string, ProviderTestResult>>({});

  const create = useMutation({
    mutationFn: api.createProvider,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["providers"] });
      setForm({ name: "", provider_type: "openai", api_key: "", base_url: "" });
      setFeedback({ type: "ok", text: "Provider saved securely (API key encrypted at rest)." });
    },
    onError: (err: Error) => setFeedback({ type: "err", text: err.message }),
  });

  const update = useMutation({
    mutationFn: ({ id, body }: { id: string; body: { name?: string; api_key?: string; base_url?: string } }) =>
      api.updateProvider(id, body),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["providers"] });
      setEditingId(null);
      setEditForm({ name: "", api_key: "", base_url: "" });
      setFeedback({ type: "ok", text: "Provider updated securely. Stored API keys are never returned." });
    },
    onError: (err: Error) => setFeedback({ type: "err", text: err.message }),
  });

  const remove = useMutation({
    mutationFn: api.deleteProvider,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["providers"] });
      setFeedback({ type: "ok", text: "Provider deleted." });
    },
    onError: (err: Error) => setFeedback({ type: "err", text: err.message }),
  });

  const toggle = useMutation({
    mutationFn: (p: ProviderConfig) => api.updateProvider(p.id, { is_active: !p.active }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["providers"] }),
    onError: (err: Error) => setFeedback({ type: "err", text: err.message }),
  });

  async function handleValidate(providerId: string) {
    setValidatingId(providerId);
    try {
      const res = await api.validateProvider(providerId);
      setValidationMap((prev) => ({ ...prev, [providerId]: res }));
    } catch (err) {
      setValidationMap((prev) => ({
        ...prev,
        [providerId]: { valid: false, error: err instanceof Error ? err.message : "Validation failed" },
      }));
    } finally {
      setValidatingId(null);
    }
  }

  async function handleDiscover(p: ProviderConfig) {
    setDiscoveringId(p.id);
    setFeedback(null);
    try {
      const res = await api.discoverProviderModels(p.id);
      setDiscoveredModels((prev) => ({ ...prev, [p.id]: res.models }));
      if (!selectedTestModel[p.id] && res.models.length > 0) {
        const preferred =
          res.models.find((m) => m === "gpt-4o-mini" || m === "gemini-2.5-flash" || m === "llama-3.1-8b-instant") ||
          res.models[0];
        setSelectedTestModel((prev) => ({ ...prev, [p.id]: preferred }));
      }
      setFeedback({ type: "ok", text: `Discovered ${res.count} model(s) from ${p.name} (free read-only check).` });
    } catch (err) {
      setFeedback({ type: "err", text: err instanceof Error ? err.message : "Model discovery failed" });
    } finally {
      setDiscoveringId(null);
    }
  }

  async function handleTestRequest(p: ProviderConfig) {
    const modelId = (selectedTestModel[p.id] || "").trim();
    if (!modelId) {
      setFeedback({ type: "err", text: "Select or enter a model ID before sending a test request." });
      return;
    }
    setTestingId(p.id);
    try {
      const res = await api.testProvider(p.id, {
        model_id: modelId,
        prompt: (testPrompt[p.id] || "Reply with OK and nothing else.").trim(),
        temperature: 0.0,
        max_tokens: 64,
      });
      setTestResults((prev) => ({ ...prev, [p.id]: res }));
    } catch (err) {
      setTestResults((prev) => ({
        ...prev,
        [p.id]: { success: false, error_type: "request_error", error: err instanceof Error ? err.message : "Test request failed" },
      }));
    } finally {
      setTestingId(null);
    }
  }

  return (
    <Layout>
      <PageHeader title="Providers" subtitle="Manage encrypted API keys, validate connections (free), discover account models, and run explicit test requests" />
      {feedback && (feedback.type === "ok" ? <SuccessBanner message={feedback.text} /> : <ErrorBanner message={feedback.text} />)}
      {providers.error && <ErrorBanner message={(providers.error as Error).message} />}

      <div className="two-column">
        <section className="card">
          <h2>Connected providers</h2>
          {providers.isLoading && <p className="muted">Loading providers...</p>}
          {(providers.data || []).map((p) => {
            const val = validationMap[p.id];
            const isEditing = editingId === p.id;
            const liveModels = discoveredModels[p.id] || [];
            const fallbackModels = catalog.data?.find((c) => c.provider_type === p.provider_type)?.models || [];
            const modelChoices = liveModels.length ? liveModels : fallbackModels;
            const tRes = testResults[p.id];
            return (
              <div key={p.id} style={{ borderBottom: "1px solid #edf0f5", padding: "12px 0" }}>
                <div className="provider-row" style={{ borderBottom: 0, padding: 0 }}>
                  <div>
                    <strong>{p.name}</strong>
                    <p>
                      {p.provider_type}
                      {p.base_url ? ` · ${p.base_url}` : ""}
                      {liveModels.length > 0 ? ` · ${liveModels.length} live models discovered` : ""}
                    </p>
                    {val && (
                      <p className={val.valid ? "success" : "error"}>
                        {val.valid ? "Connection valid (free /models check)" : `Validation failed: ${val.error || "Unknown error"}`}
                      </p>
                    )}
                  </div>
                  <span className={p.has_api_key ? "configured" : p.provider_type === "openai-compatible" ? "muted" : "missing"}>
                    {p.has_api_key ? "Key stored" : p.provider_type === "openai-compatible" ? "Keyless" : "Missing key"}
                  </span>
                  <div className="row-actions">
                    <button className="button secondary small" onClick={() => void handleValidate(p.id)} disabled={validatingId === p.id}>
                      {validatingId === p.id ? "Checking..." : "Validate"}
                    </button>
                    <button className="button secondary small" onClick={() => void handleDiscover(p)} disabled={discoveringId === p.id}>
                      {discoveringId === p.id ? "Loading..." : "Discover models"}
                    </button>
                    <button
                      className="button secondary small"
                      onClick={() => {
                        setEditingId(isEditing ? null : p.id);
                        setEditForm({ name: p.name, api_key: "", base_url: p.base_url || "" });
                      }}
                    >
                      {isEditing ? "Close" : "Edit / Key"}
                    </button>
                    <button className="button secondary small" onClick={() => toggle.mutate(p)}>
                      {p.active ? "Disable" : "Enable"}
                    </button>
                    <button
                      className="button danger small"
                      onClick={() => {
                        if (window.confirm(`Remove provider "${p.name}"?`)) {
                          remove.mutate(p.id);
                        }
                      }}
                    >
                      Delete
                    </button>
                  </div>
                </div>

                {isEditing && (
                  <form
                    className="section-box"
                    style={{ marginTop: 10 }}
                    onSubmit={(e) => {
                      e.preventDefault();
                      update.mutate({
                        id: p.id,
                        body: {
                          name: editForm.name,
                          ...(editForm.api_key.trim() ? { api_key: editForm.api_key.trim() } : {}),
                          ...(p.provider_type === "openai-compatible" ? { base_url: editForm.base_url } : {}),
                        },
                      });
                    }}
                  >
                    <div className="form-grid">
                      <label>Name<input required value={editForm.name} onChange={(e) => setEditForm({ ...editForm, name: e.target.value })} /></label>
                      <label>New API key (leave blank to keep existing)<input type="password" value={editForm.api_key} onChange={(e) => setEditForm({ ...editForm, api_key: e.target.value })} placeholder="••••••••" /></label>
                    </div>
                    {p.provider_type === "openai-compatible" && (
                      <label>Base URL<input value={editForm.base_url} onChange={(e) => setEditForm({ ...editForm, base_url: e.target.value })} /></label>
                    )}
                    <button className="button small" type="submit" disabled={update.isPending}>Save changes</button>
                  </form>
                )}

                <div className="section-box" style={{ marginTop: 10 }}>
                  <div className="muted small">Explicit single test request (only runs when clicked — may incur minimal API usage):</div>
                  <div className="form-grid">
                    <label>
                      Model ID
                      <input
                        list={`prov-models-${p.id}`}
                        value={selectedTestModel[p.id] ?? modelChoices[0] ?? ""}
                        onChange={(e) => setSelectedTestModel((prev) => ({ ...prev, [p.id]: e.target.value }))}
                        placeholder="Select or type model ID"
                      />
                      <datalist id={`prov-models-${p.id}`}>
                        {modelChoices.map((m) => (
                          <option key={m} value={m} />
                        ))}
                      </datalist>
                    </label>
                    <label>
                      Test prompt
                      <input
                        value={testPrompt[p.id] ?? "Reply with OK and nothing else."}
                        onChange={(e) => setTestPrompt((prev) => ({ ...prev, [p.id]: e.target.value }))}
                      />
                    </label>
                  </div>
                  <div className="row-actions">
                    <button
                      type="button"
                      className="button secondary small"
                      disabled={testingId === p.id}
                      onClick={() => {
                        if (!selectedTestModel[p.id] && modelChoices[0]) {
                          setSelectedTestModel((prev) => ({ ...prev, [p.id]: modelChoices[0] }));
                        }
                        void handleTestRequest({ ...p });
                      }}
                    >
                      {testingId === p.id ? "Sending request..." : "Send test request"}
                    </button>
                  </div>
                  {tRes && (
                    <div className={`output-box ${tRes.success ? "eval-pass" : "eval-fail"}`} style={{ marginTop: 6 }}>
                      {tRes.success ? (
                        <>
                          <div className="output-head">
                            <strong>{tRes.model_id}</strong>
                            <span>
                              {tRes.latency_ms != null ? `${tRes.latency_ms.toFixed(0)} ms` : "—"} ·{" "}
                              {tRes.total_tokens != null ? `${tRes.total_tokens} tok` : "tokens n/a"} ·{" "}
                              {tRes.cost_label || "Pricing unavailable"}
                            </span>
                          </div>
                          <pre>{tRes.response_text}</pre>
                        </>
                      ) : (
                        <p className="error">[{tRes.error_type || "error"}] {tRes.error}</p>
                      )}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
          {!providers.isLoading && !(providers.data || []).length && (
            <Empty
              title="No AI providers connected yet"
              text="No AI providers connected yet. Connect your first provider to start benchmarking."
            />
          )}
        </section>

        <section className="card">
          <h2>Add provider</h2>
          <form
            onSubmit={(e: FormEvent) => {
              e.preventDefault();
              setFeedback(null);
              create.mutate({
                name: form.name,
                provider_type: form.provider_type,
                api_key: form.api_key || undefined,
                base_url: form.base_url || undefined,
              });
            }}
          >
            <label>
              Provider name
              <input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="e.g. OpenAI Production" />
            </label>
            <label>
              Provider type
              <select value={form.provider_type} onChange={(e) => setForm({ ...form, provider_type: e.target.value })}>
                {(catalog.data || [
                  { provider_type: "openai" },
                  { provider_type: "gemini" },
                  { provider_type: "anthropic" },
                  { provider_type: "groq" },
                  { provider_type: "openai-compatible" },
                ]).map((c) => (
                  <option key={c.provider_type} value={c.provider_type}>{c.provider_type}</option>
                ))}
              </select>
            </label>
            <label>
              API key {form.provider_type === "openai-compatible" ? "(optional for local)" : ""}
              <input
                type="password"
                required={form.provider_type !== "openai-compatible"}
                value={form.api_key}
                onChange={(e) => setForm({ ...form, api_key: e.target.value })}
                placeholder="Encrypted server-side with HKDF-Fernet"
              />
            </label>
            {form.provider_type === "openai-compatible" && (
              <label>
                Base URL (SSRF-validated)
                <input
                  required
                  value={form.base_url}
                  onChange={(e) => setForm({ ...form, base_url: e.target.value })}
                  placeholder="https://your-endpoint.example.com/v1"
                />
              </label>
            )}
            <button className="button" type="submit" disabled={create.isPending}>
              {create.isPending ? "Saving..." : "Save provider"}
            </button>
          </form>
        </section>
      </div>

      <section className="card">
        <h2>Supported model catalog</h2>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Provider</th>
                <th>Suggested models</th>
                <th>Streaming</th>
              </tr>
            </thead>
            <tbody>
              {(catalog.data || []).map((entry) => (
                <tr key={entry.provider_type}>
                  <td><strong>{entry.provider_type}</strong></td>
                  <td>{entry.models.join(", ")}</td>
                  <td>{entry.supports_streaming ? "Supported" : "No"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </Layout>
  );
}

export function PricingPage() {
  const queryClient = useQueryClient();
  const pricing = useQuery({ queryKey: ["pricing"], queryFn: api.pricing });
  const [form, setForm] = useState({
    provider_type: "openai",
    model_id: "",
    input_price_per_million: "0.15",
    output_price_per_million: "0.60",
    currency: "USD",
    effective_date: new Date().toISOString().slice(0, 10),
    source: "",
    version: "custom-1.0",
  });
  const [feedback, setFeedback] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  const create = useMutation({
    mutationFn: api.createPricing,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["pricing"] });
      setForm({ ...form, model_id: "", source: "" });
      setFeedback({ type: "ok", text: "Custom pricing rule added." });
    },
    onError: (err: Error) => setFeedback({ type: "err", text: err.message }),
  });

  const remove = useMutation({
    mutationFn: api.deletePricing,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["pricing"] }),
    onError: (err: Error) => setFeedback({ type: "err", text: err.message }),
  });

  return (
    <Layout>
      <PageHeader title="Model Pricing" subtitle="Sourced, configurable pricing per 1M tokens. Unpriced models report 'Pricing unavailable'." />
      <DemoBanner text="Reference global rates are seeded with source URLs and effective dates. Verify provider pricing pages before financial decisions." />
      {feedback && (feedback.type === "ok" ? <SuccessBanner message={feedback.text} /> : <ErrorBanner message={feedback.text} />)}

      <div className="two-column">
        <section className="card">
          <h2>Add custom pricing override</h2>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              create.mutate({
                provider_type: form.provider_type,
                model_id: form.model_id,
                input_price_per_million: Number(form.input_price_per_million),
                output_price_per_million: Number(form.output_price_per_million),
                currency: form.currency,
                effective_date: form.effective_date,
                source: form.source,
                version: form.version,
              });
            }}
          >
            <div className="form-grid">
              <label>
                Provider
                <select value={form.provider_type} onChange={(e) => setForm({ ...form, provider_type: e.target.value })}>
                  <option>openai</option>
                  <option>gemini</option>
                  <option>anthropic</option>
                  <option>groq</option>
                  <option>openai-compatible</option>
                </select>
              </label>
              <label>
                Model ID
                <input required value={form.model_id} onChange={(e) => setForm({ ...form, model_id: e.target.value })} placeholder="gpt-4o-mini" />
              </label>
            </div>
            <div className="form-grid">
              <label>
                Input $/1M tokens
                <input required type="number" step="0.001" min="0" value={form.input_price_per_million} onChange={(e) => setForm({ ...form, input_price_per_million: e.target.value })} />
              </label>
              <label>
                Output $/1M tokens
                <input required type="number" step="0.001" min="0" value={form.output_price_per_million} onChange={(e) => setForm({ ...form, output_price_per_million: e.target.value })} />
              </label>
            </div>
            <div className="form-grid">
              <label>
                Effective date
                <input required type="date" value={form.effective_date} onChange={(e) => setForm({ ...form, effective_date: e.target.value })} />
              </label>
              <label>
                Currency
                <input required value={form.currency} onChange={(e) => setForm({ ...form, currency: e.target.value })} />
              </label>
            </div>
            <label>
              Source URL / Reference
              <input required value={form.source} onChange={(e) => setForm({ ...form, source: e.target.value })} placeholder="https://..." />
            </label>
            <button className="button" type="submit" disabled={create.isPending}>Save pricing</button>
          </form>
        </section>

        <section className="card">
          <h2>Configured catalog</h2>
          {pricing.isLoading && <p className="muted">Loading pricing...</p>}
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Provider / Model</th>
                  <th>Input / 1M</th>
                  <th>Output / 1M</th>
                  <th>Date</th>
                  <th>Scope</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {(pricing.data || []).map((r) => (
                  <tr key={r.id}>
                    <td>
                      <strong>{r.model_id}</strong>
                      <div className="muted small">{r.provider_type} · {r.source}</div>
                    </td>
                    <td>{r.currency} {r.input_price_per_million.toFixed(3)}</td>
                    <td>{r.currency} {r.output_price_per_million.toFixed(3)}</td>
                    <td>{r.effective_date}</td>
                    <td><span className="status">{r.scope}</span></td>
                    <td>
                      {r.editable && (
                        <button className="button danger small" onClick={() => remove.mutate(r.id)}>Delete</button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </Layout>
  );
}

export function SettingsPage() {
  const queryClient = useQueryClient();
  const tokens = useQuery({ queryKey: ["tokens"], queryFn: api.tokens });
  const prompts = useQuery({ queryKey: ["prompts"], queryFn: api.prompts });
  const webhooks = useQuery({ queryKey: ["webhooks"], queryFn: api.webhooks });
  const [tokenName, setTokenName] = useState("");
  const [newRawToken, setNewRawToken] = useState<string | null>(null);
  const [promptForm, setPromptForm] = useState({ name: "", system_prompt: "", user_template: "{input}", description: "" });
  const [hookForm, setHookForm] = useState({ name: "", url: "", secret: "" });
  const [feedback, setFeedback] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  const createToken = useMutation({
    mutationFn: api.createToken,
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ["tokens"] });
      setNewRawToken(data.token || null);
      setTokenName("");
    },
    onError: (err: Error) => setFeedback({ type: "err", text: err.message }),
  });

  const revokeToken = useMutation({
    mutationFn: api.revokeToken,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["tokens"] }),
  });

  const createPrompt = useMutation({
    mutationFn: api.createPrompt,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["prompts"] });
      setPromptForm({ name: "", system_prompt: "", user_template: "{input}", description: "" });
      setFeedback({ type: "ok", text: "Prompt version saved." });
    },
    onError: (err: Error) => setFeedback({ type: "err", text: err.message }),
  });

  const deletePrompt = useMutation({
    mutationFn: api.deletePrompt,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["prompts"] }),
  });

  const createWebhook = useMutation({
    mutationFn: (b: { name: string; url: string; secret?: string; events: string[] }) => api.createWebhook(b),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["webhooks"] });
      setHookForm({ name: "", url: "", secret: "" });
      setFeedback({ type: "ok", text: "Webhook configured." });
    },
    onError: (err: Error) => setFeedback({ type: "err", text: err.message }),
  });

  const deleteWebhook = useMutation({
    mutationFn: api.deleteWebhook,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["webhooks"] }),
  });

  return (
    <Layout>
      <PageHeader
        title="Settings"
        subtitle="Manage API tokens, versioned prompt templates, signed webhooks, and pricing"
        actions={<Link className="button secondary" to="/pricing">Manage Model Pricing →</Link>}
      />
      {feedback && (feedback.type === "ok" ? <SuccessBanner message={feedback.text} /> : <ErrorBanner message={feedback.text} />)}

      <div className="two-column">
        <section className="card">
          <h2>Personal API tokens</h2>
          <form onSubmit={(e) => { e.preventDefault(); createToken.mutate({ name: tokenName, expires_days: 90 }); }}>
            <label>
              Token label
              <input required value={tokenName} onChange={(e) => setTokenName(e.target.value)} placeholder="CI evaluation runner" />
            </label>
            <button className="button" type="submit" disabled={createToken.isPending}>Generate token</button>
          </form>
          {newRawToken && (
            <div className="demo-banner" style={{ marginTop: 12 }}>
              Copy now (shown once): <code>{newRawToken}</code>
            </div>
          )}
          <div style={{ marginTop: 14 }}>
            {(tokens.data || []).map((t) => (
              <div className="provider-row" key={t.id}>
                <div>
                  <strong>{t.name}</strong>
                  <p>{t.token_prefix}… · expires {t.expires_at?.slice(0, 10) || "never"}</p>
                </div>
                <button className="button danger small" onClick={() => revokeToken.mutate(t.id)}>Revoke</button>
              </div>
            ))}
          </div>
        </section>

        <section className="card">
          <h2>Webhooks (HMAC-SHA256 signed)</h2>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              createWebhook.mutate({
                name: hookForm.name,
                url: hookForm.url,
                secret: hookForm.secret || undefined,
                events: ["benchmark.completed", "benchmark.failed", "benchmark.cancelled"],
              });
            }}
          >
            <label>Name<input required value={hookForm.name} onChange={(e) => setHookForm({ ...hookForm, name: e.target.value })} placeholder="Slack notifier" /></label>
            <label>URL (HTTPS, SSRF-validated)<input required type="url" value={hookForm.url} onChange={(e) => setHookForm({ ...hookForm, url: e.target.value })} placeholder="https://example.com/webhook" /></label>
            <label>Signing secret (optional)<input type="password" value={hookForm.secret} onChange={(e) => setHookForm({ ...hookForm, secret: e.target.value })} /></label>
            <button className="button" type="submit" disabled={createWebhook.isPending}>Add webhook</button>
          </form>
          <div style={{ marginTop: 14 }}>
            {(webhooks.data || []).map((w) => (
              <div className="provider-row" key={w.id}>
                <div>
                  <strong>{w.name}</strong>
                  <p>{w.url} · last HTTP {w.last_status_code ?? "never"}</p>
                </div>
                <button className="button danger small" onClick={() => deleteWebhook.mutate(w.id)}>Delete</button>
              </div>
            ))}
          </div>
        </section>
      </div>

      <section className="card">
        <h2>Prompt versioning</h2>
        <div className="two-column">
          <form onSubmit={(e) => { e.preventDefault(); createPrompt.mutate(promptForm); }}>
            <label>Template name (auto-increments version)<input required value={promptForm.name} onChange={(e) => setPromptForm({ ...promptForm, name: e.target.value })} placeholder="reasoning-cot" /></label>
            <label>System prompt<textarea rows={2} value={promptForm.system_prompt} onChange={(e) => setPromptForm({ ...promptForm, system_prompt: e.target.value })} placeholder="You are a precise assistant." /></label>
            <label>User template (use {"{input}"})<textarea rows={3} required value={promptForm.user_template} onChange={(e) => setPromptForm({ ...promptForm, user_template: e.target.value })} /></label>
            <button className="button" type="submit" disabled={createPrompt.isPending}>Save new version</button>
          </form>
          <div>
            {(prompts.data || []).map((p) => (
              <div className="provider-row" key={p.id}>
                <div>
                  <strong>{p.name} <span className="status">v{p.version}</span></strong>
                  <p>{p.user_template.slice(0, 90)}</p>
                </div>
                <button className="button danger small" onClick={() => deletePrompt.mutate(p.id)}>Delete</button>
              </div>
            ))}
            {!(prompts.data || []).length && <Empty text="No prompt templates saved yet." />}
          </div>
        </div>
      </section>
    </Layout>
  );
}
