# Metrics

- **Accuracy:** passed evaluations divided by valid evaluations. Failed requests are excluded.
- **Latency:** arithmetic mean, median, minimum, maximum, and 95th/99th percentile in milliseconds.
- **Cost:** `(input_tokens / 1M * input price) + (output_tokens / 1M * output price)`. Pricing must have a source and effective date.
- **Reliability:** successful and failed requests, success/error rates, and timeouts/rate-limit counts.
- **Consistency:** repeated outputs should use configured agreement or similarity methods and remain labeled, not objective truth.
- **Statistics:** mean confidence intervals use t intervals only with sufficient numerical data. Paired latency comparison uses a Wilcoxon signed-rank test. Paired binary accuracy should use McNemar's test. Small samples must not be presented as significant.
- **LLM-as-a-judge:** optional rubric-based scores are advisory and may inherit judge bias or prompt-injection effects.
