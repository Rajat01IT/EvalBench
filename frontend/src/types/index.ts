export interface User {
  id: string;
  email: string;
  display_name: string;
  created_at?: string;
}

export interface ApiToken {
  id: string;
  name: string;
  token_prefix: string;
  is_active: boolean;
  last_used_at: string | null;
  expires_at: string | null;
  created_at: string;
  token?: string;
}

export interface ProviderConfig {
  id: string;
  name: string;
  provider_type: string;
  configured: boolean;
  has_api_key: boolean;
  active: boolean;
  base_url: string | null;
  created_at?: string;
}

export interface ProviderTestResult {
  success: boolean;
  provider_type?: string;
  model_id?: string;
  response_text?: string;
  latency_ms?: number | null;
  input_tokens?: number | null;
  output_tokens?: number | null;
  total_tokens?: number | null;
  usage_reported?: boolean;
  estimated_cost?: number | null;
  cost_known?: boolean;
  currency?: string;
  cost_label?: string;
  retry_count?: number;
  error?: string | null;
  error_type?: string | null;
}

export interface ModelCatalogEntry {
  provider_type: string;
  models: string[];
  supports_streaming: boolean;
  pricing_configurable: boolean;
}

export interface TestCase {
  case_id?: string;
  id: string;
  category: string;
  input: string;
  expected_output?: string | null;
  evaluation_type: string;
  metadata: Record<string, unknown>;
}

export interface Dataset {
  id: string;
  name: string;
  description?: string | null;
  source_format: string;
  version: number;
  content_hash?: string | null;
  is_public_demo: boolean;
  editable: boolean;
  test_case_count: number;
  categories: string[];
  created_at?: string;
  test_cases?: TestCase[];
}

export interface PromptTemplate {
  id: string;
  name: string;
  description?: string | null;
  system_prompt?: string | null;
  user_template: string;
  version: number;
  parent_id?: string | null;
  created_at: string;
}

export interface PricingRecord {
  id: string;
  provider_type: string;
  model_id: string;
  input_price_per_million: number;
  output_price_per_million: number;
  currency: string;
  effective_date: string;
  source: string;
  version: string;
  scope: "global" | "custom";
  editable: boolean;
}

export interface WebhookConfig {
  id: string;
  name: string;
  url: string;
  has_secret: boolean;
  events: string[];
  is_active: boolean;
  last_status_code: number | null;
  last_triggered_at: string | null;
  created_at: string;
}

export interface BenchmarkModelStatus {
  id: string;
  provider_id?: string | null;
  provider_type: string;
  model_id: string;
  display_name: string;
  status: string;
  completed_cases: number;
  failed_cases: number;
  error_message?: string | null;
}

export interface BenchmarkRun {
  id: string;
  name?: string | null;
  dataset_id: string | null;
  dataset_name?: string | null;
  dataset_version?: number | null;
  prompt_template_id?: string | null;
  baseline_run_id?: string | null;
  model_count?: number;
  status: string;
  progress: number;
  completed_cases: number;
  failed_cases: number;
  total_cases: number;
  configuration?: Record<string, unknown>;
  is_demo: boolean;
  error_message?: string | null;
  created_at: string;
  started_at?: string | null;
  finished_at?: string | null;
  models?: BenchmarkModelStatus[];
}

export interface LatencySummary {
  average: number | null;
  median: number | null;
  std: number | null;
  min: number | null;
  max: number | null;
  p50: number | null;
  p95: number | null;
  p99: number | null;
  sample_size: number;
}

export interface WilsonCI {
  proportion: number | null;
  low: number | null;
  high: number | null;
  sample_size: number;
  method: string;
  warning?: string | null;
}

export interface ModelResult {
  benchmark_model_id: string;
  provider_id?: string | null;
  model_id: string;
  display_name: string;
  provider_type: string;
  status: string;
  accuracy: number | null;
  accuracy_ci: WilsonCI;
  deterministic_evaluations: { passed: number; valid: number };
  judge_evaluations: { passed: number; valid: number; accuracy: number | null; average_score: number | null; advisory: boolean };
  latency: LatencySummary;
  failure_latency_avg: number | null;
  streaming: { ttft_ms_avg: number | null; tokens_per_sec_avg: number | null; samples: number };
  token_usage: { input: number; output: number; total: number; reported_count: number; estimated_count: number };
  estimated_cost: number | null;
  cost_known: boolean;
  cost_label: string;
  currency: string;
  cost_per_request: number | null;
  cost_per_correct_answer: number | null;
  error_rate: number | null;
  success_rate: number | null;
  reliability: {
    total_requests: number;
    successful_requests: number;
    failed_requests: number;
    timeout_count: number;
    rate_limit_count: number;
    auth_error_count: number;
    total_retries: number;
    timeout_rate: number | null;
  };
  consistency: {
    available: boolean;
    exact_agreement_rate: number | null;
    pass_all_rate: number | null;
    pass_any_rate: number | null;
    repeated_cases: number;
    note: string;
  };
  sample_size: number;
}

export interface RunResultsResponse {
  run_id: string;
  name?: string | null;
  status: string;
  is_demo: boolean;
  dataset_name?: string | null;
  dataset_version?: number | null;
  models: ModelResult[];
}

export interface CaseOutputItem {
  benchmark_model_id: string;
  repeated_run: number;
  success: boolean;
  output_text: string | null;
  error: string | null;
  error_type: string | null;
  retry_count: number;
  latency_ms: number | null;
  ttft_ms: number | null;
  tokens_per_sec: number | null;
  input_tokens: number | null;
  output_tokens: number | null;
  usage_reported: boolean;
  estimated_cost: number | null;
  cost_known: boolean;
  evaluations: Array<{
    evaluation_type: string;
    score: number | null;
    passed: boolean | null;
    is_judge_based: boolean;
    explanation: string | null;
  }>;
}

export interface RunCaseRow {
  external_id: string;
  category: string;
  input: string;
  expected_output: string | null;
  evaluation_type: string;
  outputs: CaseOutputItem[];
}

export interface RunCasesResponse {
  run_id: string;
  is_demo: boolean;
  total: number;
  models: Array<{ id: string; display_name: string; model_id: string; provider_type: string }>;
  cases: RunCaseRow[];
}

export interface RunAnalyticsResponse {
  run_id: string;
  is_demo: boolean;
  per_model: Array<{
    benchmark_model_id: string;
    model_id: string;
    display_name: string;
    provider_type: string;
    latency: LatencySummary;
    latency_mean_ci: { mean: number | null; low: number | null; high: number | null; sample_size: number; method: string; warning?: string | null };
    latency_bootstrap_ci: { mean: number | null; low: number | null; high: number | null; sample_size: number; method: string };
    accuracy_wilson_ci: WilsonCI;
  }>;
  paired_comparisons: Array<{
    model_a: string;
    model_b: string;
    latency_test: { method: string; sample_size: number; significant: boolean | null; p_value: number | null; median_diff_ms?: number | null; effect_size_cohens_d?: number | null; warning?: string | null };
    accuracy_test: { method: string; sample_size: number; significant: boolean | null; p_value: number | null; b_only_first_passed: number; c_only_second_passed: number; accuracy_diff?: number | null; warning?: string | null };
  }>;
  note: string;
}

export interface LeaderboardEntry {
  provider_type: string;
  model_id: string;
  display_name: string;
  run_count: number;
  sample_size: number;
  accuracy: number | null;
  avg_latency_ms: number | null;
  p95_latency_ms: number | null;
  avg_cost_per_request: number | null;
  cost_known: boolean;
  success_rate: number | null;
  includes_demo: boolean;
}

export interface LeaderboardResponse {
  entries: LeaderboardEntry[];
  pareto: Array<{ model_id: string; display_name: string; accuracy: number; avg_latency_ms: number }>;
}

export interface CompareRunsResponse {
  run_id: string;
  baseline_run_id: string;
  any_regression: boolean;
  comparisons: Array<{
    provider_type: string;
    model_id: string;
    target_accuracy: number | null;
    baseline_accuracy: number | null;
    accuracy_delta: number | null;
    target_latency_ms: number | null;
    baseline_latency_ms: number | null;
    latency_delta_ms: number | null;
    regression_detected: boolean;
  }>;
}
