import math
from typing import Any

import numpy as np
from scipy import stats


def _safe_float(value: Any) -> float | None:
    if value is None:
        return None
    f = float(value)
    if math.isnan(f) or math.isinf(f):
        return None
    return f


def latency_summary(values: list[float]) -> dict[str, float | int | None]:
    clean = [float(v) for v in values if v is not None and not math.isnan(float(v)) and not math.isinf(float(v))]
    if not clean:
        return {
            "average": None,
            "median": None,
            "std": None,
            "min": None,
            "max": None,
            "p50": None,
            "p95": None,
            "p99": None,
            "sample_size": 0,
        }
    arr = np.asarray(clean, dtype=float)
    std_val = float(np.std(arr, ddof=1)) if len(arr) >= 2 else 0.0
    median_val = float(np.median(arr))
    return {
        "average": _safe_float(np.mean(arr)),
        "median": _safe_float(median_val),
        "std": _safe_float(std_val),
        "min": _safe_float(np.min(arr)),
        "max": _safe_float(np.max(arr)),
        "p50": _safe_float(np.percentile(arr, 50)),
        "p95": _safe_float(np.percentile(arr, 95)),
        "p99": _safe_float(np.percentile(arr, 99)),
        "sample_size": len(clean),
    }


def mean_ci(values: list[float], confidence: float = 0.95) -> dict[str, Any]:
    clean = [float(v) for v in values if v is not None and not math.isnan(float(v)) and not math.isinf(float(v))]
    if not clean:
        return {"mean": None, "low": None, "high": None, "sample_size": 0, "method": "none", "warning": "No data."}
    arr = np.asarray(clean, dtype=float)
    mean = float(np.mean(arr))
    if len(arr) < 2:
        return {"mean": mean, "low": mean, "high": mean, "sample_size": 1, "method": "point-only", "warning": "Sample size < 2; CI not meaningful."}
    sem = float(stats.sem(arr))
    if sem == 0.0 or math.isnan(sem) or np.allclose(arr, arr[0]):
        return {"mean": mean, "low": mean, "high": mean, "sample_size": len(arr), "method": "zero-variance", "warning": "Zero variance across observations."}
    low, high = stats.t.interval(confidence, len(arr) - 1, loc=mean, scale=sem)
    warning = "Small sample (n < 30); t-interval assumes approximate normality." if len(arr) < 30 else None
    return {
        "mean": _safe_float(mean),
        "low": _safe_float(low),
        "high": _safe_float(high),
        "sample_size": len(arr),
        "method": "student-t",
        "warning": warning,
    }


def wilson_ci(successes: int, total: int, confidence: float = 0.95) -> dict[str, Any]:
    """Wilson score interval for binomial proportions, guaranteed within [0, 1]."""
    if total <= 0:
        return {"proportion": None, "low": None, "high": None, "sample_size": 0, "method": "wilson", "warning": "No evaluations."}
    p = max(0.0, min(1.0, successes / total))
    z = float(stats.norm.ppf(1.0 - (1.0 - confidence) / 2.0))
    denom = 1.0 + (z * z) / total
    center = (p + (z * z) / (2.0 * total)) / denom
    half = (z * math.sqrt((p * (1.0 - p) + (z * z) / (4.0 * total)) / total)) / denom
    warning = "Small sample (n < 30); interpret interval cautiously." if total < 30 else None
    return {
        "proportion": round(p, 6),
        "low": round(max(0.0, center - half), 6),
        "high": round(min(1.0, center + half), 6),
        "sample_size": total,
        "method": "wilson-score",
        "warning": warning,
    }


def bootstrap_ci(values: list[float], confidence: float = 0.95, n_resamples: int = 1000, seed: int = 42) -> dict[str, Any]:
    clean = [float(v) for v in values if v is not None and not math.isnan(float(v)) and not math.isinf(float(v))]
    if not clean:
        return {"mean": None, "low": None, "high": None, "sample_size": 0, "method": "bootstrap"}
    arr = np.asarray(clean, dtype=float)
    mean = float(np.mean(arr))
    if len(arr) < 2 or np.allclose(arr, arr[0]):
        return {"mean": mean, "low": mean, "high": mean, "sample_size": len(arr), "method": "bootstrap"}
    rng = np.random.default_rng(seed)
    idx = rng.integers(0, len(arr), size=(n_resamples, len(arr)))
    sample_means = arr[idx].mean(axis=1)
    alpha = (1.0 - confidence) / 2.0
    low = float(np.quantile(sample_means, alpha))
    high = float(np.quantile(sample_means, 1.0 - alpha))
    return {
        "mean": _safe_float(mean),
        "low": _safe_float(low),
        "high": _safe_float(high),
        "sample_size": len(arr),
        "resamples": n_resamples,
        "method": "bootstrap-percentile",
    }


def cohens_d_paired(first: list[float], second: list[float]) -> float | None:
    if len(first) != len(second) or len(first) < 2:
        return None
    diff = np.asarray(first, dtype=float) - np.asarray(second, dtype=float)
    sd = float(np.std(diff, ddof=1))
    if sd == 0.0 or math.isnan(sd):
        return 0.0
    return _safe_float(np.mean(diff) / sd)


def paired_latency_test(first: list[float], second: list[float]) -> dict[str, Any]:
    pairs = min(len(first), len(second))
    if pairs < 3:
        return {
            "method": "wilcoxon-signed-rank",
            "sample_size": pairs,
            "significant": None,
            "p_value": None,
            "effect_size_cohens_d": None,
            "warning": "Insufficient paired samples (n < 3).",
        }
    a = np.asarray(first[:pairs], dtype=float)
    b = np.asarray(second[:pairs], dtype=float)
    diff = a - b
    if np.allclose(diff, 0.0):
        return {
            "method": "wilcoxon-signed-rank",
            "sample_size": pairs,
            "significant": False,
            "p_value": 1.0,
            "median_diff_ms": 0.0,
            "effect_size_cohens_d": 0.0,
            "warning": "All paired differences are zero.",
        }
    res = stats.wilcoxon(diff)
    p_val = _safe_float(res.pvalue)
    return {
        "method": "wilcoxon-signed-rank",
        "sample_size": pairs,
        "significant": bool(p_val < 0.05) if p_val is not None else None,
        "p_value": p_val,
        "median_diff_ms": _safe_float(np.median(diff)),
        "effect_size_cohens_d": cohens_d_paired(a.tolist(), b.tolist()),
        "warning": "Small sample (n < 10); low statistical power." if pairs < 10 else None,
    }


def mcnemar_test(first_passed: list[bool], second_passed: list[bool]) -> dict[str, Any]:
    """Exact binomial McNemar test for paired binary accuracy outcomes."""
    pairs = min(len(first_passed), len(second_passed))
    if pairs == 0:
        return {
            "method": "mcnemar-exact",
            "sample_size": 0,
            "significant": None,
            "p_value": None,
            "b_only_first_passed": 0,
            "c_only_second_passed": 0,
            "warning": "No paired binary evaluations.",
        }
    b = sum(1 for a, c in zip(first_passed[:pairs], second_passed[:pairs]) if a and not c)
    c = sum(1 for a, d in zip(first_passed[:pairs], second_passed[:pairs]) if (not a) and d)
    n_disc = b + c
    if n_disc == 0:
        return {
            "method": "mcnemar-exact",
            "sample_size": pairs,
            "significant": False,
            "p_value": 1.0,
            "b_only_first_passed": 0,
            "c_only_second_passed": 0,
            "accuracy_diff": 0.0,
            "warning": "No discordant pairs; models agreed on all cases.",
        }
    p_val = float(stats.binomtest(min(b, c), n_disc, 0.5).pvalue)
    acc_diff = (b - c) / pairs
    return {
        "method": "mcnemar-exact",
        "sample_size": pairs,
        "significant": bool(p_val < 0.05),
        "p_value": _safe_float(p_val),
        "b_only_first_passed": b,
        "c_only_second_passed": c,
        "accuracy_diff": round(acc_diff, 6),
        "warning": "Small sample of discordant pairs (< 10); low statistical power." if n_disc < 10 else None,
    }


def compute_consistency(grouped_outputs: dict[str, list[str]], grouped_passes: dict[str, list[bool]] | None = None) -> dict[str, Any]:
    """Measure consistency across repeated runs of identical test cases."""
    repeated_groups = {k: v for k, v in grouped_outputs.items() if len(v) >= 2}
    if not repeated_groups:
        return {
            "available": False,
            "exact_agreement_rate": None,
            "pass_all_rate": None,
            "pass_any_rate": None,
            "repeated_cases": 0,
            "note": "Requires repeat_runs >= 2 to compute consistency.",
        }
    agreements = sum(1 for outputs in repeated_groups.values() if len({o.strip() for o in outputs}) == 1)
    pass_all_rate = None
    pass_any_rate = None
    if grouped_passes:
        pass_groups = {k: v for k, v in grouped_passes.items() if len(v) >= 2}
        if pass_groups:
            pass_all_rate = round(sum(1 for ps in pass_groups.values() if all(ps)) / len(pass_groups), 6)
            pass_any_rate = round(sum(1 for ps in pass_groups.values() if any(ps)) / len(pass_groups), 6)
    return {
        "available": True,
        "exact_agreement_rate": round(agreements / len(repeated_groups), 6),
        "pass_all_rate": pass_all_rate,
        "pass_any_rate": pass_any_rate,
        "repeated_cases": len(repeated_groups),
        "note": "Exact normalized string agreement across repeated runs.",
    }
