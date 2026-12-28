import math
import numpy as np
from scipy import stats


def latency_summary(values: list[float]) -> dict:
    if not values:
        return {"average": None, "median": None, "min": None, "max": None, "p95": None, "p99": None}
    array = np.asarray(values, dtype=float)
    return {
        "average": float(np.mean(array)),
        "median": float(np.median(array)),
        "min": float(np.min(array)),
        "max": float(np.max(array)),
        "p95": float(np.percentile(array, 95)),
        "p99": float(np.percentile(array, 99)),
    }


def mean_ci(values: list[float], confidence: float = 0.95) -> dict:
    if not values:
        return {"mean": None, "low": None, "high": None, "sample_size": 0}
    array = np.asarray(values, dtype=float)
    mean = float(np.mean(array))
    if len(array) < 2:
        return {"mean": mean, "low": mean, "high": mean, "sample_size": 1}
    interval = stats.t.interval(confidence, len(array) - 1, loc=mean, scale=stats.sem(array))
    return {"mean": mean, "low": float(interval[0]), "high": float(interval[1]), "sample_size": len(array)}


def paired_latency_test(first: list[float], second: list[float]) -> dict:
    pairs = min(len(first), len(second))
    if pairs < 3:
        return {"method": "insufficient-data", "sample_size": pairs, "significant": None, "p_value": None}
    result = stats.wilcoxon(np.asarray(first[:pairs]) - np.asarray(second[:pairs]))
    return {"method": "wilcoxon-signed-rank", "sample_size": pairs, "significant": bool(result.pvalue < 0.05), "p_value": float(result.pvalue)}
