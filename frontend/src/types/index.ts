export interface Dataset {
  id: string;
  name: string;
  description?: string;
  source_format: string;
  test_case_count: number;
  categories: string[];
  test_cases?: TestCase[];
}

export interface TestCase {
  id: string;
  category: string;
  input: string;
  expected_output?: string;
  evaluation_type: string;
  metadata: Record<string, unknown>;
}

export interface BenchmarkRun {
  id: string;
  dataset_id: string;
  status: string;
  progress: number;
  completed_cases: number;
  failed_cases: number;
  total_cases: number;
  is_demo: boolean;
  created_at: string;
}
