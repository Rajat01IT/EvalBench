import pytest
from pydantic import ValidationError

from app.core.config import Settings
from app.core.crypto import decrypt_secret, encrypt_secret
from app.core.security import (
    create_access_token,
    decode_access_token,
    hash_password,
    sanitize_error,
    sign_webhook_payload,
    validate_outbound_url,
    verify_password,
)


def test_production_rejects_weak_secret():
    with pytest.raises(ValidationError):
        Settings(app_env="production", secret_key="change-me")
    with pytest.raises(ValidationError):
        Settings(app_env="production", secret_key="short")
    ok = Settings(app_env="production", secret_key="a" * 40, cors_origins="https://app.example.com")
    assert ok.is_production is True


def test_production_rejects_wildcard_cors():
    s = Settings(app_env="production", secret_key="a" * 40, cors_origins="*")
    with pytest.raises(ValueError):
        _ = s.cors_origin_list


def test_sanitize_error_strips_gemini_key_and_bearer():
    fake_gemini = "AIzaSyFakeSecretValueForTesting12345"
    fake_openai = "sk-FakeOpenAISecretValueForTesting12345"
    raw = f"Client error 404 for url 'https://generativelanguage.googleapis.com/v1beta/models/x?key={fake_gemini}' Authorization: Bearer {fake_openai}"
    clean = sanitize_error(raw, extra_secrets=[fake_gemini, fake_openai])
    assert fake_gemini not in clean
    assert fake_openai not in clean
    assert "[REDACTED]" in clean


def test_ssrf_blocks_metadata_private_and_bad_schemes():
    for bad in [
        "http://169.254.169.254/latest/meta-data",
        "http://metadata.google.internal/computeMetadata/v1/",
        "http://127.0.0.1:8000/api/v1/health",
        "http://10.0.0.1/internal",
        "http://192.168.1.1/admin",
        "file:///etc/passwd",
        "ftp://example.com/data",
        "https://user:pass@example.com/v1",
        "http://localhost:11434/v1",
    ]:
        with pytest.raises(ValueError):
            validate_outbound_url(bad, allow_private=False, resolve_dns=False)

    # Cloud metadata stays blocked even when allow_private=True
    with pytest.raises(ValueError):
        validate_outbound_url("http://169.254.169.254/latest/meta-data", allow_private=True, resolve_dns=False)

    # Public HTTPS passes
    assert validate_outbound_url("https://api.openai.com/v1/", resolve_dns=False) == "https://api.openai.com/v1"


def test_crypto_hkdf_roundtrip_and_password_hash():
    secret = "fake-provider-key-xyz"
    enc = encrypt_secret(secret)
    assert secret not in enc
    assert decrypt_secret(enc) == secret

    pw_hash = hash_password("MySecurePass#99")
    assert verify_password("MySecurePass#99", pw_hash) is True
    assert verify_password("WrongPass#99", pw_hash) is False


def test_jwt_and_webhook_signature():
    token = create_access_token("u-123", "test@example.com", expires_minutes=5)
    claims = decode_access_token(token)
    assert claims["sub"] == "u-123"
    assert claims["email"] == "test@example.com"

    expired = create_access_token("u-123", "test@example.com", expires_minutes=-1)
    with pytest.raises(ValueError, match="expired"):
        decode_access_token(expired)

    sig = sign_webhook_payload("whsec_test", b'{"ok":true}')
    assert len(sig) == 64


def test_unauthenticated_routes_blocked():
    from fastapi.testclient import TestClient
    from app.main import app

    with TestClient(app) as anon:
        assert anon.get("/api/v1/providers").status_code == 401
        assert anon.get("/api/v1/datasets").status_code == 401
        assert anon.get("/api/v1/benchmarks").status_code == 401
        assert anon.get("/api/v1/pricing").status_code == 401
        assert anon.get("/api/v1/prompts").status_code == 401
        assert anon.get("/api/v1/webhooks").status_code == 401


def test_user_isolation_across_resources(client, auth_user_a, auth_user_b):
    ha, hb = auth_user_a["headers"], auth_user_b["headers"]

    # User A creates provider, dataset, prompt, webhook
    p_a = client.post("/api/v1/providers", headers=ha, json={"name": "Alice OpenAI", "provider_type": "openai", "api_key": "fake-alice-key"}).json()
    d_a = client.post("/api/v1/datasets", headers=ha, json={"name": "Alice Secret DS", "test_cases": [{"id": "c1", "input": "Hi", "expected_output": "Hi"}]}).json()
    pr_a = client.post("/api/v1/prompts", headers=ha, json={"name": "alice-tpl", "user_template": "Answer: {input}"}).json()
    w_a = client.post("/api/v1/webhooks", headers=ha, json={"name": "Alice Hook", "url": "https://93.184.216.34/hook", "events": ["benchmark.completed"]}).json()
    r_a = client.post("/api/v1/benchmarks", headers=ha, json={
        "dataset_id": d_a["id"],
        "is_demo": True,
        "models": [{"provider_type": "openai", "model_id": "gpt-4o-mini"}],
    }).json()

    # User B must NOT see or access any of Alice's private resources
    assert all(p["id"] != p_a["id"] for p in client.get("/api/v1/providers", headers=hb).json())
    assert client.delete(f"/api/v1/providers/{p_a['id']}", headers=hb).status_code == 404
    assert client.get(f"/api/v1/datasets/{d_a['id']}", headers=hb).status_code == 404
    assert client.delete(f"/api/v1/datasets/{d_a['id']}", headers=hb).status_code == 403
    assert client.get(f"/api/v1/benchmarks/{r_a['id']}", headers=hb).status_code == 404
    assert client.get(f"/api/v1/benchmarks/{r_a['id']}/results", headers=hb).status_code == 404
    assert client.get(f"/api/v1/benchmarks/{r_a['id']}/analytics", headers=hb).status_code == 404
    assert client.post(f"/api/v1/benchmarks/{r_a['id']}/cancel", headers=hb).status_code == 404
    assert client.delete(f"/api/v1/prompts/{pr_a['id']}", headers=hb).status_code == 404
    assert client.delete(f"/api/v1/webhooks/{w_a['id']}", headers=hb).status_code == 404


def test_personal_api_token_auth_and_revoke(client, auth_user_a):
    ha = auth_user_a["headers"]
    tok = client.post("/api/v1/auth/tokens", headers=ha, json={"name": "CI Token"}).json()
    assert tok["token"].startswith("llmb_")
    me = client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {tok['token']}"})
    assert me.status_code == 200
    assert client.delete(f"/api/v1/auth/tokens/{tok['id']}", headers=ha).status_code == 200
    assert client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {tok['token']}"}).status_code == 401


def test_ssrf_blocks_decimal_and_hex_loopback():
    for obf in ["http://2130706433/v1", "http://0x7f000001/v1"]:
        try:
            validate_outbound_url(obf, allow_private=False, resolve_dns=True)
            assert False, f"Expected SSRF block for {obf}"
        except ValueError:
            pass


def test_rate_limiter_triggers_429():
    from app.core.config import get_settings
    from unittest.mock import patch
    from fastapi.testclient import TestClient
    from app.main import app

    get_settings.cache_clear()
    with patch.dict("os.environ", {"RATE_LIMIT_PER_MINUTE": "3"}):
        get_settings.cache_clear()
        with TestClient(app) as rl_client:
            codes = [rl_client.get("/api/v1/models").status_code for _ in range(5)]
            assert 429 in codes
    get_settings.cache_clear()
