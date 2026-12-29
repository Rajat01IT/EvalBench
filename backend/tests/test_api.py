import asyncio
from unittest.mock import AsyncMock, MagicMock, patch

from app.benchmark.engine import execute_benchmark
from app.core.database import SessionLocal
from app.models.entities import BenchmarkModel, BenchmarkRun


def test_health_and_models_catalog(client):
    r = client.get("/api/v1/health")
    assert r.status_code == 200
    assert r.json()["database"] == "ok"

    m = client.get("/api/v1/models")
    assert m.status_code == 200
    types = {entry["provider_type"] for entry in m.json()}
    assert {"openai", "gemini", "anthropic", "groq", "openai-compatible"}.issubset(types)


def test_demo_dataset_visible_and_immutable_for_users(client, auth_user_a):
    ha = auth_user_a["headers"]
    datasets = client.get("/api/v1/datasets", headers=ha).json()
    demo = [d for d in datasets if d["is_public_demo"]]
    assert len(demo) >= 1
    # Users cannot delete public demo datasets
    assert client.delete(f"/api/v1/datasets/{demo[0]['id']}", headers=ha).status_code == 403


def test_provider_crud_and_ssrf_rejected(client, auth_user_a):
    ha = auth_user_a["headers"]
    # Invalid provider type rejected
    assert client.post("/api/v1/providers", headers=ha, json={"name": "Bad", "provider_type": "unknown"}).status_code == 422
    # SSRF URL rejected
    assert client.post(
        "/api/v1/providers",
        headers=ha,
        json={"name": "Meta", "provider_type": "openai-compatible", "base_url": "http://169.254.169.254/latest/meta-data"},
    ).status_code == 422

    # Valid provider created, updated, listed without key, deleted
    created = client.post(
        "/api/v1/providers",
        headers=ha,
        json={"name": "OpenAI Main", "provider_type": "openai", "api_key": "sk-test-secret-123456"},
    )
    assert created.status_code == 200
    pid = created.json()["id"]
    listed = client.get("/api/v1/providers", headers=ha).json()
    assert all("api_key" not in p and "encrypted" not in str(p).lower() for p in listed)
    assert client.patch(f"/api/v1/providers/{pid}", headers=ha, json={"is_active": False}).json()["active"] is False
    assert client.delete(f"/api/v1/providers/{pid}", headers=ha).status_code == 200


def test_dataset_csv_metadata_json_jsonl_and_duplicates(client, auth_user_a):
    ha = auth_user_a["headers"]
    ds = client.post("/api/v1/datasets", headers=ha, json={"name": "Upload Suite", "test_cases": []}).json()
    ds_id = ds["id"]

    # CSV WITH metadata JSON column (previously returned 422!)
    csv_body = 'id,category,input,expected_output,evaluation_type,metadata\nc1,math,2+2?,4,exact_match,"{""case_sensitive"":false}"\n'
    rc = client.post(f"/api/v1/datasets/{ds_id}/upload", headers=ha, files={"file": ("data.csv", csv_body.encode(), "text/csv")})
    assert rc.status_code == 200, rc.text
    assert rc.json()["imported"] == 1
    assert rc.json()["dataset_version"] == 2

    # Duplicate ID returns 409 (previously crashed 500!)
    rc_dup = client.post(f"/api/v1/datasets/{ds_id}/upload", headers=ha, files={"file": ("dup.csv", csv_body.encode(), "text/csv")})
    assert rc_dup.status_code == 409

    # JSON upload
    json_body = '[{"id":"j1","category":"json","input":"Return ok","expected_output":"{\\"status\\":\\"ok\\"}","evaluation_type":"json_validation"}]'
    rj = client.post(f"/api/v1/datasets/{ds_id}/upload", headers=ha, files={"file": ("data.json", json_body.encode(), "application/json")})
    assert rj.status_code == 200, rj.text

    # Non-dict JSONL rejected cleanly with 422
    rb = client.post(f"/api/v1/datasets/{ds_id}/upload", headers=ha, files={"file": ("bad.jsonl", b"[1,2,3]\n", "application/jsonl")})
    assert rb.status_code == 422

    # JSONL valid
    jsonl_body = '{"id":"jl1","category":"num","input":"Speed?","expected_output":"60 km/h","evaluation_type":"numeric_tolerance"}\n'
    rjl = client.post(f"/api/v1/datasets/{ds_id}/upload", headers=ha, files={"file": ("data.jsonl", jsonl_body.encode(), "application/jsonl")})
    assert rjl.status_code == 200, rjl.text

    # Verify preview returns 3 cases
    detail = client.get(f"/api/v1/datasets/{ds_id}", headers=ha).json()
    assert detail["test_case_count"] == 3


def test_pricing_catalog_and_unpriced_model(client, auth_user_a):
    ha = auth_user_a["headers"]
    items = client.get("/api/v1/pricing", headers=ha).json()
    assert len(items) >= 1
    custom = client.post("/api/v1/pricing", headers=ha, json={
        "provider_type": "openai",
        "model_id": "my-custom-eval-model",
        "input_price_per_million": 1.0,
        "output_price_per_million": 2.0,
        "currency": "USD",
        "effective_date": "2026-01-01",
        "source": "Internal contract",
    })
    assert custom.status_code == 200
    cid = custom.json()["id"]
    assert client.delete(f"/api/v1/pricing/{cid}", headers=ha).status_code == 200


def test_benchmark_multi_model_mocked_cases_analytics_compare_export(client, auth_user_a):
    ha = auth_user_a["headers"]
    # Setup providers
    p1 = client.post("/api/v1/providers", headers=ha, json={"name": "OA Bench", "provider_type": "openai", "api_key": "sk-fake-oa-123456"}).json()
    p2 = client.post("/api/v1/providers", headers=ha, json={"name": "AN Bench", "provider_type": "anthropic", "api_key": "sk-ant-fake-123456"}).json()

    ds = client.post("/api/v1/datasets", headers=ha, json={
        "name": "Bench Suite",
        "test_cases": [
            {"id": "t1", "category": "math", "input": "2+2?", "expected_output": "4", "evaluation_type": "exact_match"},
            {"id": "t2", "category": "geo", "input": "Capital of France?", "expected_output": "Paris", "evaluation_type": "exact_match"},
            {"id": "t3", "category": "json", "input": "Status JSON", "expected_output": '{"status":"ok"}', "evaluation_type": "json_validation"},
        ],
    }).json()

    def make_mock_post(url, headers=None, json=None, **kwargs):
        m = MagicMock()
        m.status_code = 200
        m.headers = {}
        prompt = (json.get("messages") or [{}])[-1].get("content", "")
        if "2+2" in prompt:
            out = "4"
        elif "France" in prompt:
            out = "Paris" if "openai" in url else "Lyon"
        else:
            out = '{"status":"ok"}'
        if "anthropic" in url:
            m.json.return_value = {"content": [{"type": "text", "text": out}], "usage": {"input_tokens": 10, "output_tokens": 5}}
        else:
            m.json.return_value = {"choices": [{"message": {"content": out}}], "usage": {"prompt_tokens": 10, "completion_tokens": 5}}
        return m

    mock_http = AsyncMock()
    mock_http.__aenter__.return_value = mock_http
    mock_http.__aexit__.return_value = False
    mock_http.post.side_effect = make_mock_post

    with patch("app.benchmark.engine.httpx.AsyncClient", return_value=mock_http):
        run1 = client.post("/api/v1/benchmarks", headers=ha, json={
            "name": "=FormulaInjectedName",
            "dataset_id": ds["id"],
            "is_demo": False,
            "temperature": 0.0,
            "max_output_tokens": 128,
            "concurrency": 2,
            "models": [
                {"provider_id": p1["id"], "provider_type": "openai", "model_id": "gpt-4o-mini", "display_name": "=GPT-4o-mini"},
                {"provider_id": p2["id"], "provider_type": "anthropic", "model_id": "claude-3-5-haiku-latest", "display_name": "Claude Haiku"},
            ],
        })
        assert run1.status_code == 200, run1.text
        run_id = run1.json()["id"]

    res = client.get(f"/api/v1/benchmarks/{run_id}/results", headers=ha)
    assert res.status_code == 200
    models = {m["model_id"]: m for m in res.json()["models"]}
    assert models["gpt-4o-mini"]["accuracy"] == 1.0
    assert models["claude-3-5-haiku-latest"]["accuracy"] == 2 / 3
    assert models["gpt-4o-mini"]["cost_known"] is True
    assert models["gpt-4o-mini"]["cost_per_correct_answer"] is not None

    # Analytics 404 check
    assert client.get("/api/v1/benchmarks/nonexistent-id/analytics", headers=ha).status_code == 404
    ana = client.get(f"/api/v1/benchmarks/{run_id}/analytics", headers=ha).json()
    assert len(ana["paired_comparisons"]) == 1
    for pm in ana["per_model"]:
        assert 0.0 <= pm["accuracy_wilson_ci"]["low"] <= pm["accuracy_wilson_ci"]["high"] <= 1.0

    # Per-case inspection + disagreement filter
    cases = client.get(f"/api/v1/benchmarks/{run_id}/cases?only_disagreements=true", headers=ha).json()
    assert cases["total"] == 1
    assert cases["cases"][0]["external_id"] == "t2"

    # CSV export neutralizes formula injection
    csv_resp = client.get(f"/api/v1/benchmarks/{run_id}/export?format=csv", headers=ha)
    assert csv_resp.status_code == 200
    assert "'=GPT-4o-mini" in csv_resp.text

    # Dataset delete blocked without force when referenced by run
    assert client.delete(f"/api/v1/datasets/{ds['id']}", headers=ha).status_code == 409

    # Leaderboard includes both models
    lb = client.get("/api/v1/benchmarks/leaderboard", headers=ha).json()
    assert len(lb["entries"]) >= 2

    # Regression compare against self reports no regression
    cmp = client.get(f"/api/v1/benchmarks/compare?run_id={run_id}&baseline_run_id={run_id}", headers=ha).json()
    assert cmp["any_regression"] is False


def test_cancellation_preserved_and_all_failed_marked_failed(client, auth_user_a):
    ha = auth_user_a["headers"]
    ds = client.post("/api/v1/datasets", headers=ha, json={
        "name": "Cancel Suite",
        "test_cases": [{"id": "c1", "input": "Hi", "expected_output": "Hi"}],
    }).json()

    # Pre-cancelled run must stay cancelled
    db = SessionLocal()
    try:
        run = BenchmarkRun(
            owner_id=auth_user_a["user_id"],
            dataset_id=ds["id"],
            status="cancelled",
            is_demo=True,
            configuration={"repeat_runs": 1, "concurrency": 1},
        )
        db.add(run)
        db.flush()
        db.add(BenchmarkModel(run_id=run.id, provider_type="openai", model_id="gpt-4o-mini", display_name="Test"))
        db.commit()
        asyncio.run(execute_benchmark(db, run.id))
        db.refresh(run)
        assert run.status == "cancelled"
        assert run.completed_cases == 0
    finally:
        db.close()

    # Run with unconfigured provider fails 100% -> status must be 'failed', NOT 'completed'
    rb = client.post("/api/v1/benchmarks", headers=ha, json={
        "dataset_id": ds["id"],
        "is_demo": False,
        "models": [{"provider_type": "groq", "model_id": "llama-3.1-8b-instant"}],
    }).json()
    detail = client.get(f"/api/v1/benchmarks/{rb['id']}", headers=ha).json()
    assert detail["status"] == "failed"
    assert detail["failed_cases"] == 1


def test_csv_blank_trailing_rows_and_malformed_extra_columns(client, auth_user_a):
    ha = auth_user_a["headers"]
    ds = client.post("/api/v1/datasets", headers=ha, json={"name": "CSV Edge Suite", "test_cases": []}).json()
    ds_id = ds["id"]

    # Trailing blank lines must be skipped cleanly
    csv_blanks = "id,category,input,expected_output,evaluation_type\nb1,gen,Hello?,Hi,contains\n   \n,\n"
    ok = client.post(f"/api/v1/datasets/{ds_id}/upload", headers=ha, files={"file": ("blanks.csv", csv_blanks.encode(), "text/csv")})
    assert ok.status_code == 200, ok.text
    assert ok.json()["imported"] == 1

    # Malformed extra unquoted column returns 422
    csv_extra = "id,input\nb2,Hello,EXTRA_BAD_COL\n"
    bad = client.post(f"/api/v1/datasets/{ds_id}/upload", headers=ha, files={"file": ("extra.csv", csv_extra.encode(), "text/csv")})
    assert bad.status_code == 422


def test_provider_patch_empty_key_does_not_wipe_stored_secret(client, auth_user_a):
    ha = auth_user_a["headers"]
    p = client.post("/api/v1/providers", headers=ha, json={"name": "Keep Key Test", "provider_type": "openai", "api_key": "sk-keep-me-123456"}).json()
    upd = client.patch(f"/api/v1/providers/{p['id']}", headers=ha, json={"api_key": "   "}).json()
    assert upd["has_api_key"] is True
    cleared = client.patch(f"/api/v1/providers/{p['id']}", headers=ha, json={"clear_api_key": True}).json()
    assert cleared["has_api_key"] is False
    client.delete(f"/api/v1/providers/{p['id']}", headers=ha)


def test_cost_per_correct_does_not_double_count_judge_plus_det(client, auth_user_a):
    ha = auth_user_a["headers"]
    p1 = client.post("/api/v1/providers", headers=ha, json={"name": "Cost Check OA", "provider_type": "openai", "api_key": "sk-fake-cost-123456"}).json()
    ds = client.post("/api/v1/datasets", headers=ha, json={
        "name": "Double Count Suite",
        "test_cases": [{"id": "d1", "category": "gen", "input": "Capital of France?", "expected_output": "Paris", "evaluation_type": "exact_match"}],
    }).json()

    def make_mock_post(url, headers=None, json=None, **kwargs):
        m = MagicMock()
        m.status_code = 200
        m.headers = {}
        msgs = json.get("messages") or []
        if any("impartial evaluation judge" in str(x.get("content", "")) for x in msgs):
            m.json.return_value = {"choices": [{"message": {"content": '{"score": 1.0, "passed": true, "reasoning": "Exact"}'}}], "usage": {"prompt_tokens": 100, "completion_tokens": 20}}
        else:
            m.json.return_value = {"choices": [{"message": {"content": "Paris"}}], "usage": {"prompt_tokens": 1000, "completion_tokens": 1000}}
        return m

    mock_http = AsyncMock()
    mock_http.__aenter__.return_value = mock_http
    mock_http.__aexit__.return_value = False
    mock_http.post.side_effect = make_mock_post

    with patch("app.benchmark.engine.httpx.AsyncClient", return_value=mock_http):
        run = client.post("/api/v1/benchmarks", headers=ha, json={
            "dataset_id": ds["id"],
            "is_demo": False,
            "evaluation_methods": ["llm_judge"],
            "judge_model": {"provider_id": p1["id"], "provider_type": "openai", "model_id": "gpt-4o-mini"},
            "models": [{"provider_id": p1["id"], "provider_type": "openai", "model_id": "gpt-4o-mini"}],
        }).json()

    res = client.get(f"/api/v1/benchmarks/{run['id']}/results", headers=ha).json()["models"][0]
    assert res["deterministic_evaluations"]["passed"] == 1
    assert res["judge_evaluations"]["passed"] == 1
    # Cost per correct must equal total_cost / 1 (NOT total_cost / 2!)
    assert abs(res["cost_per_correct_answer"] - res["estimated_cost"]) < 1e-12
    client.delete(f"/api/v1/providers/{p1['id']}", headers=ha)
