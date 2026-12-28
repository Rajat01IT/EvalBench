const API_BASE = import.meta.env.VITE_API_BASE_URL || "/api/v1";

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const response = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers: { "Content-Type": "application/json", ...options?.headers },
  });
  if (!response.ok) {
    const body = await response.json().catch(() => ({ detail: "Request failed" }));
    throw new Error(body.detail || "Request failed");
  }
  return response.json();
}

export const api = {
  health: () => request<{ status: string }>("/health"),
  datasets: () => request<import("../types").Dataset[]>("/datasets"),
  dataset: (id: string) => request<import("../types").Dataset>(`/datasets/${id}`),
  createDataset: (body: unknown) => request<import("../types").Dataset>("/datasets", {
    method: "POST", body: JSON.stringify(body),
  }),
  deleteDataset: (id: string) => request<{ deleted: boolean }>(`/datasets/${id}`, { method: "DELETE" }),
  providers: () => request<Array<{ id: string; name: string; provider_type: string; configured: boolean }>>("/providers"),
  createProvider: (body: unknown) => request<unknown>("/providers", { method: "POST", body: JSON.stringify(body) }),
  validateProvider: (providerId: string) => request<{ valid: boolean; error: string | null }>("/providers/validate", {
    method: "POST", body: JSON.stringify({ provider_id: providerId }),
  }),
  benchmarks: () => request<import("../types").BenchmarkRun[]>("/benchmarks"),
  benchmark: (id: string) => request<import("../types").BenchmarkRun>(`/benchmarks/${id}`),
  startBenchmark: (body: unknown) => request<{ id: string; is_demo: boolean }>("/benchmarks", {
    method: "POST", body: JSON.stringify(body),
  }),
  cancelBenchmark: (id: string) => request<unknown>(`/benchmarks/${id}/cancel`, { method: "POST" }),
  results: (id: string) => request<{ run_id: string; is_demo: boolean; models: ModelResult[] }>(`/benchmarks/${id}/results`),
};

export interface ModelResult {
  model_id: string;
  display_name: string;
  provider_type: string;
  accuracy: number | null;
  latency: { average: number | null; p95: number | null; median: number | null };
  token_usage: { input: number; output: number; total: number };
  estimated_cost: number;
  error_rate: number | null;
  success_rate: number | null;
  sample_size: number;
}
