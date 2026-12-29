from functools import lru_cache
from pydantic import model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

_INSECURE_SECRET_KEYS = {
    "",
    "change-me",
    "development-only-change-me",
    "secret",
    "changeme",
    "replace-me",
}


class Settings(BaseSettings):
    app_name: str = "LLM Benchmarking Platform"
    app_env: str = "development"
    secret_key: str = "development-only-change-me"
    database_url: str = "sqlite:///./llm_benchmarks.db"
    redis_url: str = "redis://localhost:6379/0"
    cors_origins: str = "http://localhost:5173"
    demo_mode: bool = True
    upload_max_bytes: int = 10 * 1024 * 1024
    max_upload_rows: int = 5000
    max_models_per_run: int = 10
    max_cases_per_run: int = 2000
    allow_private_provider_urls: bool = False
    allow_custom_python_eval: bool = False
    jwt_expire_minutes: int = 60 * 24
    rate_limit_per_minute: int = 180
    enable_celery: bool = False
    default_max_retries: int = 2
    request_timeout_seconds: float = 60.0
    db_pool_size: int = 10
    db_max_overflow: int = 20
    seed_demo_data: bool = True

    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    @model_validator(mode="after")
    def validate_production_secrets(self) -> "Settings":
        env = self.app_env.lower().strip()
        if env not in {"development", "dev", "test", "testing"}:
            if self.secret_key.strip().lower() in _INSECURE_SECRET_KEYS or len(self.secret_key.strip()) < 32:
                raise ValueError(
                    "SECRET_KEY must be set to a strong random value (at least 32 characters) "
                    f"when APP_ENV='{self.app_env}'."
                )
        return self

    @property
    def is_production(self) -> bool:
        return self.app_env.lower().strip() not in {"development", "dev", "test", "testing"}

    @property
    def cors_origin_list(self) -> list[str]:
        origins = [origin.strip() for origin in self.cors_origins.split(",") if origin.strip()]
        if self.is_production and "*" in origins:
            raise ValueError("Wildcard CORS origins ('*') are not allowed in production.")
        return origins


@lru_cache
def get_settings() -> Settings:
    return Settings()
