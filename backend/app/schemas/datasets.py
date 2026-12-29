from typing import Any

from pydantic import BaseModel, Field


class TestCaseCreate(BaseModel):
    id: str = Field(min_length=1, max_length=255)
    category: str = Field(default="general", max_length=100)
    input: str = Field(min_length=1)
    expected_output: str | None = None
    evaluation_type: str = "exact_match"
    metadata: dict[str, Any] = Field(default_factory=dict)


class TestCaseUpdate(BaseModel):
    category: str | None = Field(default=None, max_length=100)
    input: str | None = Field(default=None, min_length=1)
    expected_output: str | None = None
    evaluation_type: str | None = None
    metadata: dict[str, Any] | None = None


class DatasetCreate(BaseModel):
    name: str = Field(min_length=1, max_length=255)
    description: str | None = None
    test_cases: list[TestCaseCreate] = Field(default_factory=list)


class DatasetUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=255)
    description: str | None = None


class DatasetResponse(BaseModel):
    id: str
    name: str
    description: str | None
    source_format: str
    version: int
    test_case_count: int
    categories: list[str]
    is_public_demo: bool = False
