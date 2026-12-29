import asyncio
from unittest.mock import AsyncMock, MagicMock, patch

import httpx

from app.providers.adapters import AnthropicProvider, GeminiProvider, GroqProvider, OpenAIProvider
from app.providers.base import ProviderError


def _make_resp(status: int, json_body: dict | None = None, headers: dict | None = None, text: str = ""):
    r = MagicMock()
    r.status_code = status
    r.headers = headers or {}
    r.text = text
    if json_body is not None:
        r.json.return_value = json_body
    else:
        r.json.side_effect = ValueError("not json")
    return r


def test_openai_list_models_and_generate():
    mock_client = AsyncMock()
    mock_client.get.return_value = _make_resp(200, {"data": [{"id": "gpt-4o-mini"}, {"id": "gpt-4.1-mini"}]})
    mock_client.post.return_value = _make_resp(200, {
        "choices": [{"message": {"content": "Paris"}}],
        "usage": {"prompt_tokens": 14, "completion_tokens": 2},
    })
    p = OpenAIProvider(api_key="sk-fake-openai-12345", model_id="gpt-4o-mini", max_retries=0)
    models = asyncio.run(p.list_models(client=mock_client))
    assert models == ["gpt-4.1-mini", "gpt-4o-mini"]
    res = asyncio.run(p.generate("Capital?", temperature=0.0, max_tokens=64, client=mock_client))
    assert res.text == "Paris"
    assert res.input_tokens == 14 and res.output_tokens == 2 and res.usage_reported is True
    assert mock_client.post.call_args.kwargs["json"]["temperature"] == 0.0
    assert mock_client.post.call_args.kwargs["json"]["max_tokens"] == 64


def test_gemini_list_models_filters_generate_content():
    mock_client = AsyncMock()
    mock_client.get.return_value = _make_resp(200, {
        "models": [
            {"name": "models/gemini-2.5-flash", "supportedGenerationMethods": ["generateContent"]},
            {"name": "models/text-embedding-004", "supportedGenerationMethods": ["embedContent"]},
        ]
    })
    p = GeminiProvider(api_key="AIzaFakeGeminiKey12345", model_id="gemini-2.5-flash", max_retries=0)
    models = asyncio.run(p.list_models(client=mock_client))
    assert models == ["gemini-2.5-flash"]
    url = mock_client.get.call_args.args[0]
    headers = mock_client.get.call_args.kwargs["headers"]
    assert "key=" not in url
    assert headers["x-goog-api-key"] == "AIzaFakeGeminiKey12345"


def test_groq_adapter_official_endpoint_and_usage():
    mock_client = AsyncMock()
    mock_client.get.return_value = _make_resp(200, {"data": [{"id": "llama-3.1-8b-instant"}]})
    mock_client.post.return_value = _make_resp(200, {
        "choices": [{"message": {"content": "OK"}}],
        "usage": {"prompt_tokens": 9, "completion_tokens": 1},
    })
    p = GroqProvider(api_key="gsk_fake_groq_key_12345", model_id="llama-3.1-8b-instant", max_retries=0)
    assert asyncio.run(p.list_models(client=mock_client)) == ["llama-3.1-8b-instant"]
    assert mock_client.get.call_args.args[0] == "https://api.groq.com/openai/v1/models"
    res = asyncio.run(p.generate("Ping", client=mock_client))
    assert res.text == "OK" and res.input_tokens == 9 and res.output_tokens == 1


def test_anthropic_adapter_headers_list_models_and_generate():
    mock_client = AsyncMock()
    mock_client.get.return_value = _make_resp(200, {"data": [{"id": "claude-3-5-haiku-latest"}]})
    mock_client.post.return_value = _make_resp(200, {
        "content": [{"type": "text", "text": "Hello "}, {"type": "text", "text": "Claude"}],
        "usage": {"input_tokens": 11, "output_tokens": 3},
    })
    p = AnthropicProvider(api_key="sk-ant-fake-key-12345", model_id="claude-3-5-haiku-latest", max_retries=0)
    assert asyncio.run(p.list_models(client=mock_client)) == ["claude-3-5-haiku-latest"]
    res = asyncio.run(p.generate("Hi", temperature=0.0, max_tokens=100, client=mock_client))
    assert res.text == "Hello Claude"
    assert res.input_tokens == 11 and res.output_tokens == 3
    headers = mock_client.post.call_args.kwargs["headers"]
    assert headers["x-api-key"] == "sk-ant-fake-key-12345"
    assert headers["anthropic-version"] == "2023-06-01"


def test_error_classifications_invalid_creds_model_quota_timeout_ratelimit():
    secret = "sk-fake-secret-never-leak-999"
    p = OpenAIProvider(api_key=secret, model_id="nonexistent-model", max_retries=0)

    cases = [
        (_make_resp(401, {"error": {"message": f"Invalid key {secret}"}}), "auth"),
        (_make_resp(404, {"error": {"message": "The model does not exist"}}), "model_not_found"),
        (_make_resp(429, {"error": {"message": "You exceeded your current quota (insufficient_quota)"}}), "insufficient_quota"),
        (_make_resp(429, {"error": {"message": "Rate limit reached"}}, headers={"Retry-After": "1"}), "rate_limit"),
    ]
    for resp, expected_type in cases:
        mc = AsyncMock()
        mc.post.return_value = resp
        try:
            asyncio.run(p.generate("Hi", client=mc))
            assert False, f"Expected ProviderError({expected_type})"
        except ProviderError as exc:
            assert exc.error_type == expected_type
            assert secret not in str(exc)

    mc_timeout = AsyncMock()
    mc_timeout.post.side_effect = httpx.ReadTimeout("timed out")
    try:
        asyncio.run(p.generate("Hi", client=mc_timeout))
        assert False, "Expected timeout ProviderError"
    except ProviderError as exc:
        assert exc.error_type == "timeout"


def test_provider_api_discover_and_explicit_test_and_cost_unavailable(client, auth_user_a):
    ha = auth_user_a["headers"]
    secret = "AIzaFakeSecretKeyNeverExpose99999"
    prov = client.post("/api/v1/providers", headers=ha, json={
        "name": "Phase3 Gemini",
        "provider_type": "gemini",
        "api_key": secret,
    }).json()
    pid = prov["id"]
    assert secret not in str(prov)

    # Mock list_models discovery
    with patch("app.providers.adapters.GeminiProvider.list_models", new=AsyncMock(return_value=["gemini-2.5-flash", "gemini-2.5-pro"])):
        disc = client.get(f"/api/v1/providers/{pid}/models", headers=ha)
        assert disc.status_code == 200
        assert disc.json()["models"] == ["gemini-2.5-flash", "gemini-2.5-pro"]

    # Explicit test request with unpriced model reports "Pricing unavailable" (no invented price!)
    from app.providers.base import ProviderResponse
    mock_resp = ProviderResponse(
        text="OK",
        input_tokens=10,
        output_tokens=1,
        usage_reported=True,
        latency_ms=142.5,
    )
    with patch("app.providers.adapters.GeminiProvider.generate", new=AsyncMock(return_value=mock_resp)):
        tr = client.post(f"/api/v1/providers/{pid}/test", headers=ha, json={
            "model_id": "gemini-2.5-flash",
            "prompt": "Reply with OK.",
            "temperature": 0.0,
            "max_tokens": 32,
        })
        assert tr.status_code == 200
        body = tr.json()
        assert body["success"] is True
        assert body["response_text"] == "OK"
        assert body["total_tokens"] == 11
        assert body["cost_known"] is False
        assert body["cost_label"] == "Pricing unavailable"
        assert secret not in str(body)

    # Error on explicit test request scrubs key verbatim
    with patch("app.providers.adapters.GeminiProvider.generate", new=AsyncMock(side_effect=ProviderError(f"Provider HTTP 401: bad {secret}", error_type="auth"))):
        tr_err = client.post(f"/api/v1/providers/{pid}/test", headers=ha, json={"model_id": "gemini-2.5-flash"})
        assert tr_err.status_code == 200
        assert tr_err.json()["success"] is False
        assert tr_err.json()["error_type"] == "auth"
        assert secret not in str(tr_err.json())

    # Cleanup
    client.delete(f"/api/v1/providers/{pid}", headers=ha)


def test_real_mode_mocked_missing_usage_does_not_substitute_demo(client, auth_user_a):
    ha = auth_user_a["headers"]
    p = client.post("/api/v1/providers", headers=ha, json={
        "name": "Phase3 NoUsage Groq",
        "provider_type": "groq",
        "api_key": "gsk_fake_test_no_usage_1234",
    }).json()
    ds = client.post("/api/v1/datasets", headers=ha, json={
        "name": "Phase3 Real Check DS",
        "test_cases": [{"id": "q1", "input": "2+2?", "expected_output": "4", "evaluation_type": "exact_match"}],
    }).json()

    mock_http = AsyncMock()
    mock_http.__aenter__.return_value = mock_http
    mock_http.__aexit__.return_value = False
    mock_http.post.return_value = _make_resp(200, {"choices": [{"message": {"content": "4"}}]})

    with patch("app.benchmark.engine.httpx.AsyncClient", return_value=mock_http):
        run = client.post("/api/v1/benchmarks", headers=ha, json={
            "dataset_id": ds["id"],
            "is_demo": False,
            "temperature": 0.0,
            "max_output_tokens": 100,
            "models": [{"provider_id": p["id"], "provider_type": "groq", "model_id": "llama-3.1-8b-instant"}],
        }).json()

    detail = client.get(f"/api/v1/benchmarks/{run['id']}/results", headers=ha).json()
    assert detail["is_demo"] is False
    model = detail["models"][0]
    assert model["accuracy"] == 1.0
    assert model["cost_known"] is False
    assert model["cost_label"] == "Pricing unavailable"
    assert model["token_usage"]["reported_count"] == 0
    client.delete(f"/api/v1/providers/{p['id']}", headers=ha)
