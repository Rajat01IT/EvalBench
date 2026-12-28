from fastapi.testclient import TestClient
from app.main import app
from app.core.database import Base, engine
from app.main import startup

client = TestClient(app)
Base.metadata.create_all(bind=engine)
startup()


def test_health():
    response = client.get("/api/v1/health")
    assert response.status_code == 200
    assert response.json()["database"] in ("ok", "degraded")


def test_demo_dataset_exists():
    response = client.get("/api/v1/datasets")
    assert response.status_code == 200
    assert len(response.json()) >= 1
