from pydantic import BaseModel, Field


class BenchmarkModelConfig(BaseModel):
    provider_type: str
    model_id: str
    display_name: str | None = None


class BenchmarkCreate(BaseModel):
    dataset_id: str
    models: list[BenchmarkModelConfig] = Field(min_length=1)
    temperature: float = Field(default=0.2, ge=0.0, le=2.0)
    max_output_tokens: int = Field(default=1024, ge=1, le=32768)
    concurrency: int = Field(default=3, ge=1, le=20)
    repeat_runs: int = Field(default=1, ge=1, le=10)
    evaluation_methods: list[str] = Field(default_factory=lambda: ["exact_match"])
    judge_model: BenchmarkModelConfig | None = None
