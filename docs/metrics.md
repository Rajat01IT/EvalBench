# Evaluation & Statistical Methodology

## Evaluation Methods

- **`exact_match`**: Exact string equality with optional whitespace normalization (default on) and case sensitivity (default off).
- **`contains`**: Substring match with configurable case sensitivity.
- **`keyword_match`**: Fraction of required keywords present; passes only when all required keywords match.
- **`numeric_tolerance`**: Extracts explicit answer phrases, unit-matched numbers, or primary numeric values (avoiding arbitrary trailing numbers) and applies `max(abs_tol, abs(expected) * rel_tol)`.
- **`json_validation`**: Parses JSON (stripping Markdown code fences) and validates against `json_schema`, `subset`, `exact`, or `keys_only` (default when `expected_output` is supplied).
- **`custom_python`**: Disabled by default (`ALLOW_CUSTOM_PYTHON_EVAL=false`). When enabled, evaluates safe AST-restricted expressions only (no `exec`, imports, or attribute traversal).
- **`llm_judge`**: Delimited, prompt-injection-hardened rubric prompt producing structured JSON `{score, passed, reasoning}`. Clearly flagged `is_judge_based=true` and kept separate from deterministic scores.

## Statistical Metrics

- **Latency**: Mean, median, standard deviation, min, max, P50, P95, P99 computed on **successful requests only**. Failed request latency is reported separately.
- **Accuracy CI**: Wilson score interval (guaranteed within `[0, 1]`).
- **Latency CI**: Student's t-interval (guards zero-variance to avoid `NaN`) and percentile bootstrap CI.
- **Paired comparisons**: Aligned strictly by `(test_case_external_id, repeat_run)`:
  - Latency: Wilcoxon signed-rank test + Cohen's d effect size (handles all-zero differences safely).
  - Accuracy: Exact binomial McNemar's test.
- **Consistency**: Across `repeat_runs >= 2`, reports `exact_agreement_rate`, `pass_all_rate`, and `pass_any_rate`.
- **Cost**: Calculated strictly from configured `PricingRecord` entries (user override → global catalog). Unpriced models report `cost_known=false` and `"Pricing unavailable"`.
- **Small sample warnings**: Intervals and tests flag `n < 30` (or `< 10` discordant pairs) and must not be interpreted as conclusive superiority.
