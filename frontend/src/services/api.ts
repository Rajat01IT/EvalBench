import type {
  ApiToken,
  BenchmarkRun,
  CompareRunsResponse,
  Dataset,
  LeaderboardResponse,
  ModelCatalogEntry,
  PricingRecord,
  PromptTemplate,
  ProviderConfig,
  RunAnalyticsResponse,
  RunCasesResponse,
  RunResultsResponse,
  TestCase,
  User,
  WebhookConfig,
} from "../types";

export const API_BASE = import.meta.env.VITE_API_BASE_URL || "/api/v1";
const TOKEN_KEY = "llmb_access_token";

export function getStoredToken(): string | null {
  try {
    return window.localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setStoredToken(token: string | null): void {
  try {
    if (token) {
      window.localStorage.setItem(TOKEN_KEY, token);
    } else {
      window.localStorage.removeItem(TOKEN_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

export function escapeCsvCell(value: unknown): string {
  const raw = value === null || value === undefined ? "" : String(value);
  const safe = raw.length > 0 && ["=", "+", "-", "@", "\t", "\r"].includes(raw[0]) ? `'${raw}` : raw;
  if (safe.includes(",") || safe.includes('"') || safe.includes("\n") || safe.includes("\r")) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const token = getStoredToken();
  const headers = new Headers(options?.headers);
  if (!(options?.body instanceof FormData) && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  if (token && !headers.has("Authorization")) {
    headers.set("Authorization", `Bearer ${token}`);
  }
  const response = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers,
    credentials: "include",
  });
  if (!response.ok) {
    const body = await response.json().catch(() => ({ detail: `Request failed (HTTP ${response.status})` }));
    const err = new Error(body.detail || `Request failed (HTTP ${response.status})`) as Error & { status?: number };
    err.status = response.status;
    throw err;
  }
  return response.json();
}

export const api = {
  health: () => request<{ status: string; database: string; demo_mode: boolean; celery_enabled: boolean }>("/health"),

  // Auth
  register: (body: { email: string; display_name: string; password: string }) =>
    request<{ access_token: string; token_type: string; user: User }>("/auth/register", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  login: (body: { email: string; password: string }) =>
    request<{ access_token: string; token_type: string; user: User }>("/auth/login", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  logout: () => request<{ logged_out: boolean }>("/auth/logout", { method: "POST" }),
  me: () => request<User>("/auth/me"),
  tokens: () => request<ApiToken[]>("/auth/tokens"),
  createToken: (body: { name: string; expires_days?: number }) =>
    request<ApiToken>("/auth/tokens", { method: "POST", body: JSON.stringify(body) }),
  revokeToken: (id: string) => request<{ deleted: boolean }>(`/auth/tokens/${id}`, { method: "DELETE" }),

  // Providers & models
  models: () => request<ModelCatalogEntry[]>("/models"),
  providers: () => request<ProviderConfig[]>("/providers"),
  createProvider: (body: { name: string; provider_type: string; api_key?: string; base_url?: string }) =>
    request<ProviderConfig>("/providers", { method: "POST", body: JSON.stringify(body) }),
  updateProvider: (id: string, body: { name?: string; api_key?: string; clear_api_key?: boolean; base_url?: string; is_active?: boolean }) =>
    request<ProviderConfig>(`/providers/${id}`, { method: "PATCH", body: JSON.stringify(body) }),
  deleteProvider: (id: string) => request<{ deleted: boolean }>(`/providers/${id}`, { method: "DELETE" }),
  validateProvider: (providerId: string) =>
    request<{ valid: boolean; error: string | null }>("/providers/validate", {
      method: "POST",
      body: JSON.stringify({ provider_id: providerId }),
    }),
  discoverProviderModels: (providerId: string) =>
    request<{ provider_id: string; provider_type: string; models: string[]; count: number }>(`/providers/${providerId}/models`),
  testProvider: (providerId: string, body: { model_id: string; prompt?: string; temperature?: number; max_tokens?: number }) =>
    request<import("../types").ProviderTestResult>(`/providers/${providerId}/test`, {
      method: "POST",
      body: JSON.stringify(body),
    }),

  // Datasets
  datasets: () => request<Dataset[]>("/datasets"),
  dataset: (id: string) => request<Dataset>(`/datasets/${id}`),
  createDataset: (body: { name: string; description?: string; test_cases?: TestCase[] }) =>
    request<Dataset>("/datasets", { method: "POST", body: JSON.stringify(body) }),
  updateDataset: (id: string, body: { name?: string; description?: string }) =>
    request<Dataset>(`/datasets/${id}`, { method: "PATCH", body: JSON.stringify(body) }),
  deleteDataset: (id: string, force = false) =>
    request<{ deleted: boolean }>(`/datasets/${id}${force ? "?force=true" : ""}`, { method: "DELETE" }),
  uploadDataset: (id: string, file: File) => {
    const form = new FormData();
    form.append("file", file);
    return request<{ imported: number; dataset_version: number; content_hash: string }>(`/datasets/${id}/upload`, {
      method: "POST",
      body: form,
    });
  },
  addTestCase: (datasetId: string, body: TestCase) =>
    request<TestCase>(`/datasets/${datasetId}/cases`, { method: "POST", body: JSON.stringify(body) }),
  updateTestCase: (datasetId: string, caseId: string, body: Partial<TestCase>) =>
    request<TestCase>(`/datasets/${datasetId}/cases/${caseId}`, { method: "PATCH", body: JSON.stringify(body) }),
  deleteTestCase: (datasetId: string, caseId: string) =>
    request<{ deleted: boolean }>(`/datasets/${datasetId}/cases/${caseId}`, { method: "DELETE" }),

  // Pricing
  pricing: () => request<PricingRecord[]>("/pricing"),
  createPricing: (body: Omit<PricingRecord, "id" | "scope" | "editable">) =>
    request<PricingRecord>("/pricing", { method: "POST", body: JSON.stringify(body) }),
  deletePricing: (id: string) => request<{ deleted: boolean }>(`/pricing/${id}`, { method: "DELETE" }),

  // Prompts
  prompts: () => request<PromptTemplate[]>("/prompts"),
  createPrompt: (body: { name: string; description?: string; system_prompt?: string; user_template: string }) =>
    request<PromptTemplate>("/prompts", { method: "POST", body: JSON.stringify(body) }),
  deletePrompt: (id: string) => request<{ deleted: boolean }>(`/prompts/${id}`, { method: "DELETE" }),

  // Webhooks
  webhooks: () => request<WebhookConfig[]>("/webhooks"),
  createWebhook: (body: { name: string; url: string; secret?: string; events: string[] }) =>
    request<WebhookConfig>("/webhooks", { method: "POST", body: JSON.stringify(body) }),
  updateWebhook: (id: string, body: { is_active?: boolean; url?: string; name?: string; events?: string[] }) =>
    request<WebhookConfig>(`/webhooks/${id}`, { method: "PATCH", body: JSON.stringify(body) }),
  deleteWebhook: (id: string) => request<{ deleted: boolean }>(`/webhooks/${id}`, { method: "DELETE" }),

  // Benchmarks
  benchmarks: () => request<BenchmarkRun[]>("/benchmarks"),
  benchmark: (id: string) => request<BenchmarkRun>(`/benchmarks/${id}`),
  startBenchmark: (body: unknown) =>
    request<{ id: string; status: string; is_demo: boolean }>("/benchmarks", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  cancelBenchmark: (id: string) => request<{ id: string; status: string }>(`/benchmarks/${id}/cancel`, { method: "POST" }),
  deleteBenchmark: (id: string) => request<{ deleted: boolean }>(`/benchmarks/${id}`, { method: "DELETE" }),
  results: (id: string) => request<RunResultsResponse>(`/benchmarks/${id}/results`),
  cases: (id: string, params?: { category?: string; only_failed?: boolean; only_disagreements?: boolean; limit?: number; offset?: number }) => {
    const qs = new URLSearchParams();
    if (params?.category) qs.set("category", params.category);
    if (params?.only_failed) qs.set("only_failed", "true");
    if (params?.only_disagreements) qs.set("only_disagreements", "true");
    if (params?.limit) qs.set("limit", String(params.limit));
    if (params?.offset) qs.set("offset", String(params.offset));
    const q = qs.toString();
    return request<RunCasesResponse>(`/benchmarks/${id}/cases${q ? `?${q}` : ""}`);
  },
  analytics: (id: string) => request<RunAnalyticsResponse>(`/benchmarks/${id}/analytics`),
  leaderboard: (includeDemo = true, category?: string) => {
    const qs = new URLSearchParams({ include_demo: String(includeDemo) });
    if (category) qs.set("category", category);
    return request<LeaderboardResponse>(`/benchmarks/leaderboard?${qs.toString()}`);
  },
  compareRuns: (runId: string, baselineRunId: string) =>
    request<CompareRunsResponse>(`/benchmarks/compare?run_id=${encodeURIComponent(runId)}&baseline_run_id=${encodeURIComponent(baselineRunId)}`),
};
