import os
import sys
import tempfile
from pathlib import Path

import pytest

# Ensure backend/ is importable even when invoked via standalone `pytest`
_BACKEND_DIR = str(Path(__file__).resolve().parents[1])
if _BACKEND_DIR not in sys.path:
    sys.path.insert(0, _BACKEND_DIR)

# Must configure isolated test environment BEFORE importing app modules
_TMPDIR = tempfile.mkdtemp(prefix="llmb_pytest_")
_TEST_DB = Path(_TMPDIR) / "test.db"
os.environ["APP_ENV"] = "test"
os.environ["SECRET_KEY"] = "pytest-strong-secret-key-at-least-32-chars-long!!"
os.environ["DATABASE_URL"] = f"sqlite:///{_TEST_DB.as_posix()}"
os.environ["DEMO_MODE"] = "false"
os.environ["RATE_LIMIT_PER_MINUTE"] = "0"
os.environ["ENABLE_CELERY"] = "false"
os.environ["ALLOW_PRIVATE_PROVIDER_URLS"] = "false"

from fastapi.testclient import TestClient  # noqa: E402

from app.core.config import get_settings  # noqa: E402
from app.core.database import Base, engine  # noqa: E402
from app.main import app, init_app_state  # noqa: E402

get_settings.cache_clear()
Base.metadata.drop_all(bind=engine)
init_app_state()


@pytest.fixture(scope="session")
def client():
    with TestClient(app) as test_client:
        yield test_client


def _register_and_headers(client: TestClient, email: str, display_name: str, password: str = "StrongPass123!") -> tuple[dict, str]:
    resp = client.post(
        "/api/v1/auth/register",
        json={"email": email, "display_name": display_name, "password": password},
    )
    if resp.status_code == 409:
        resp = client.post("/api/v1/auth/login", json={"email": email, "password": password})
    assert resp.status_code in (200, 201), resp.text
    data = resp.json()
    return {"Authorization": f"Bearer {data['access_token']}"}, data["user"]["id"]


@pytest.fixture(scope="session")
def auth_user_a(client: TestClient):
    headers, user_id = _register_and_headers(client, "alice@example.com", "Alice")
    return {"headers": headers, "user_id": user_id}


@pytest.fixture(scope="session")
def auth_user_b(client: TestClient):
    headers, user_id = _register_and_headers(client, "bob@example.com", "Bob")
    return {"headers": headers, "user_id": user_id}
