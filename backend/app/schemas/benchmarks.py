from pydantic import BaseModel, Field


class BenchmarkModelConfig(BaseModel):
    provider_id: str | None = None
    provider_type: str
    model_id: str = Field(min_length=1, max_length=255)
    display_name: str | None = Field(default=None, max_length=255)


class BenchmarkCreate(BaseModel):
    name: str | None = Field(default=None, max_length=200)
    dataset_id: str
    models: list[BenchmarkModelConfig] = Field(min_length=1, max_length=10)
    temperature: float = Field(default=0.2, ge=0.0, le=2.0)
    max_output_tokens: int = Field(default=1024, ge=1, le=32768)
    concurrency: int = Field(default=3, ge=1, le=20)
    repeat_runs: int = Field(default=1, ge=1, le=10)
    timeout: float = Field(default=60.0, ge=5.0, le=180.0)
    max_retries: int = Field(default=2, ge=0, le=5)
    stream: bool = False
    is_demo: bool | None = None
    prompt_template_id: str | None = None
    baseline_run_id: str | None = None
    evaluation_methods: list[str] = Field(default_factory=list)
    judge_model: BenchmarkModelConfig | None = None
    judge_rubric: str | None = Field(default=None, max_length=2000)
