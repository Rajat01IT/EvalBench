import uuid
from datetime import datetime
from sqlalchemy import Boolean, DateTime, Float, ForeignKey, Integer, String, Text, JSON, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship
from app.core.database import Base


def uuid_value() -> str:
    return str(uuid.uuid4())


class TimestampMixin:
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow, nullable=False)


class User(Base, TimestampMixin):
    __tablename__ = "users"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=uuid_value)
    email: Mapped[str] = mapped_column(String(255), unique=True, index=True)
    display_name: Mapped[str] = mapped_column(String(255))


class Provider(Base, TimestampMixin):
    __tablename__ = "providers"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=uuid_value)
    name: Mapped[str] = mapped_column(String(100), unique=True)
    provider_type: Mapped[str] = mapped_column(String(50), index=True)
    api_key_encrypted: Mapped[str | None] = mapped_column(Text, nullable=True)
    base_url: Mapped[str | None] = mapped_column(String(500), nullable=True)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    extra_config: Mapped[dict] = mapped_column(JSON, default=dict)
    models: Mapped[list["ModelConfiguration"]] = relationship(back_populates="provider")


class ModelConfiguration(Base, TimestampMixin):
    __tablename__ = "model_configurations"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=uuid_value)
    provider_id: Mapped[str] = mapped_column(ForeignKey("providers.id"), index=True)
    model_id: Mapped[str] = mapped_column(String(255), index=True)
    display_name: Mapped[str] = mapped_column(String(255))
    context_window: Mapped[int | None] = mapped_column(Integer, nullable=True)
    max_output_tokens: Mapped[int | None] = mapped_column(Integer, nullable=True)
    capabilities: Mapped[dict] = mapped_column(JSON, default=dict)
    provider: Mapped["Provider"] = relationship(back_populates="models")


class Dataset(Base, TimestampMixin):
    __tablename__ = "datasets"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=uuid_value)
    name: Mapped[str] = mapped_column(String(255), index=True)
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    source_format: Mapped[str] = mapped_column(String(20), default="jsonl")
    test_cases: Mapped[list["DatasetTestCase"]] = relationship(back_populates="dataset", cascade="all, delete-orphan")


class DatasetTestCase(Base, TimestampMixin):
    __tablename__ = "dataset_test_cases"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=uuid_value)
    dataset_id: Mapped[str] = mapped_column(ForeignKey("datasets.id"), index=True)
    external_id: Mapped[str] = mapped_column(String(255))
    category: Mapped[str] = mapped_column(String(100), default="general")
    input: Mapped[str] = mapped_column(Text)
    expected_output: Mapped[str | None] = mapped_column(Text, nullable=True)
    evaluation_type: Mapped[str] = mapped_column(String(50), default="exact_match")
    extra_metadata: Mapped[dict] = mapped_column(JSON, default=dict)
    dataset: Mapped["Dataset"] = relationship(back_populates="test_cases")
    __table_args__ = (UniqueConstraint("dataset_id", "external_id", name="uq_dataset_external_case"),)


class BenchmarkRun(Base, TimestampMixin):
    __tablename__ = "benchmark_runs"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=uuid_value)
    dataset_id: Mapped[str] = mapped_column(ForeignKey("datasets.id"), index=True)
    status: Mapped[str] = mapped_column(String(30), default="pending", index=True)
    configuration: Mapped[dict] = mapped_column(JSON, default=dict)
    progress: Mapped[float] = mapped_column(Float, default=0.0)
    completed_cases: Mapped[int] = mapped_column(Integer, default=0)
    failed_cases: Mapped[int] = mapped_column(Integer, default=0)
    total_cases: Mapped[int] = mapped_column(Integer, default=0)
    is_demo: Mapped[bool] = mapped_column(Boolean, default=False)


class BenchmarkModel(Base, TimestampMixin):
    __tablename__ = "benchmark_models"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=uuid_value)
    run_id: Mapped[str] = mapped_column(ForeignKey("benchmark_runs.id"), index=True)
    provider_type: Mapped[str] = mapped_column(String(50))
    model_id: Mapped[str] = mapped_column(String(255))
    display_name: Mapped[str] = mapped_column(String(255))


class BenchmarkResult(Base, TimestampMixin):
    __tablename__ = "benchmark_results"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=uuid_value)
    run_id: Mapped[str] = mapped_column(ForeignKey("benchmark_runs.id"), index=True)
    benchmark_model_id: Mapped[str] = mapped_column(ForeignKey("benchmark_models.id"), index=True)
    test_case_id: Mapped[str] = mapped_column(ForeignKey("dataset_test_cases.id"), index=True)
    output_text: Mapped[str | None] = mapped_column(Text, nullable=True)
    success: Mapped[bool] = mapped_column(Boolean, default=False)
    error: Mapped[str | None] = mapped_column(Text, nullable=True)
    latency_ms: Mapped[float | None] = mapped_column(Float, nullable=True)
    input_tokens: Mapped[int | None] = mapped_column(Integer, nullable=True)
    output_tokens: Mapped[int | None] = mapped_column(Integer, nullable=True)
    total_tokens: Mapped[int | None] = mapped_column(Integer, nullable=True)
    usage_reported: Mapped[bool] = mapped_column(Boolean, default=False)
    estimated_cost: Mapped[float] = mapped_column(Float, default=0.0)
    repeated_run: Mapped[int] = mapped_column(Integer, default=1)


class EvaluationResult(Base, TimestampMixin):
    __tablename__ = "evaluation_results"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=uuid_value)
    benchmark_result_id: Mapped[str] = mapped_column(ForeignKey("benchmark_results.id"), index=True)
    evaluation_type: Mapped[str] = mapped_column(String(50))
    score: Mapped[float | None] = mapped_column(Float, nullable=True)
    passed: Mapped[bool | None] = mapped_column(Boolean, nullable=True)
    explanation: Mapped[str | None] = mapped_column(Text, nullable=True)
    details: Mapped[dict] = mapped_column(JSON, default=dict)


class PricingRecord(Base, TimestampMixin):
    __tablename__ = "pricing_records"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=uuid_value)
    model_id: Mapped[str] = mapped_column(String(255), index=True)
    input_price_per_million: Mapped[float] = mapped_column(Float)
    output_price_per_million: Mapped[float] = mapped_column(Float)
    currency: Mapped[str] = mapped_column(String(10), default="USD")
    effective_date: Mapped[str] = mapped_column(String(20))
    source: Mapped[str] = mapped_column(String(500))
    version: Mapped[str] = mapped_column(String(50))
