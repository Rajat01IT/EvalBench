from app.benchmark.evaluations import evaluate
from app.analytics.statistics import latency_summary


def test_exact_match():
    assert evaluate("exact_match", "Paris", "  Paris ")["passed"] is True


def test_json_validation():
    assert evaluate("json_validation", None, '{"status":"ok"}')["passed"] is True


def test_numeric_tolerance():
    assert evaluate("numeric_tolerance", "60", "The answer is 60.4")["passed"] is True


def test_latency_summary():
    summary = latency_summary([10, 20, 30])
    assert summary["average"] == 20
    assert summary["median"] == 20
