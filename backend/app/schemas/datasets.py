from typing import Any
from pydantic import BaseModel, Field


class TestCaseCreate(BaseModel):
    id: str
    category: str = "general"
    input: str
    expected_output: str | None = None
    evaluation_type: str = "exact_match"
    metadata: dict[str, Any] = Field(default_factory=dict)


class DatasetCreate(BaseModel):
    name: str = Field(min_length=1, max_length=255)
    description: str | None = None
    test_cases: list[TestCaseCreate] = Field(default_factory=list)


class DatasetResponse(BaseModel):
    id: str
    name: str
    description: str | None
    source_format: str
    test_case_count: int
    categories: list[str]
