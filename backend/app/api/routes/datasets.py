import csv
import json
import io
from fastapi import APIRouter, Depends, HTTPException, UploadFile, File
from sqlalchemy import select
from sqlalchemy.orm import Session
from app.core.database import get_db
from app.core.config import get_settings
from app.models.entities import Dataset, DatasetTestCase
from app.schemas.datasets import DatasetCreate, TestCaseCreate

router = APIRouter(prefix="/datasets", tags=["datasets"])
SUPPORTED_TYPES = {"exact_match", "contains", "numeric_tolerance", "json_validation", "keyword_match", "llm_judge"}


def validate_case(case: TestCaseCreate) -> None:
    if not case.input.strip():
        raise ValueError("input must not be empty")
    if case.evaluation_type not in SUPPORTED_TYPES:
        raise ValueError(f"Unsupported evaluation_type: {case.evaluation_type}")


def dataset_response(dataset: Dataset, db: Session) -> dict:
    cases = db.scalars(select(DatasetTestCase).where(DatasetTestCase.dataset_id == dataset.id)).all()
    categories = sorted({case.category for case in cases})
    return {"id": dataset.id, "name": dataset.name, "description": dataset.description,
            "source_format": dataset.source_format, "test_case_count": len(cases),
            "categories": categories}


@router.post("")
def create_dataset(payload: DatasetCreate, db: Session = Depends(get_db)):
    dataset = Dataset(name=payload.name, description=payload.description)
    db.add(dataset)
    db.flush()
    seen = set()
    for item in payload.test_cases:
        validate_case(item)
        if item.id in seen:
            raise HTTPException(422, f"Duplicate test case id: {item.id}")
        seen.add(item.id)
        db.add(DatasetTestCase(
            dataset_id=dataset.id, external_id=item.id, category=item.category,
            input=item.input, expected_output=item.expected_output,
            evaluation_type=item.evaluation_type, extra_metadata=item.metadata,
        ))
    db.commit()
    db.refresh(dataset)
    return dataset_response(dataset, db)


@router.get("")
def list_datasets(db: Session = Depends(get_db)):
    datasets = db.scalars(select(Dataset).order_by(Dataset.created_at.desc())).all()
    return [dataset_response(dataset, db) for dataset in datasets]


@router.get("/{dataset_id}")
def get_dataset(dataset_id: str, db: Session = Depends(get_db)):
    dataset = db.get(Dataset, dataset_id)
    if not dataset:
        raise HTTPException(404, "Dataset not found")
    cases = db.scalars(select(DatasetTestCase).where(DatasetTestCase.dataset_id == dataset_id).order_by(DatasetTestCase.created_at)).all()
    response = dataset_response(dataset, db)
    response["test_cases"] = [
        {"id": c.external_id, "category": c.category, "input": c.input,
         "expected_output": c.expected_output, "evaluation_type": c.evaluation_type,
         "metadata": c.extra_metadata} for c in cases
    ]
    return response


@router.delete("/{dataset_id}")
def delete_dataset(dataset_id: str, db: Session = Depends(get_db)):
    dataset = db.get(Dataset, dataset_id)
    if not dataset:
        raise HTTPException(404, "Dataset not found")
    db.delete(dataset)
    db.commit()
    return {"deleted": True}


@router.post("/{dataset_id}/upload")
async def upload_dataset(dataset_id: str, file: UploadFile = File(...), db: Session = Depends(get_db)):
    dataset = db.get(Dataset, dataset_id)
    if not dataset:
        raise HTTPException(404, "Dataset not found")
    content = await file.read(get_settings().upload_max_bytes + 1)
    if len(content) > get_settings().upload_max_bytes:
        raise HTTPException(413, "Upload exceeds size limit")
    text = content.decode("utf-8")
    name = (file.filename or "").lower()
    records: list[dict] = []
    try:
        if name.endswith(".jsonl"):
            records = [json.loads(line) for line in text.splitlines() if line.strip()]
        elif name.endswith(".csv"):
            records = list(csv.DictReader(io.StringIO(text)))
        else:
            raise HTTPException(415, "Only CSV and JSONL uploads are supported")
    except json.JSONDecodeError as exc:
        raise HTTPException(422, f"Malformed JSONL: {exc.msg}")

    for index, record in enumerate(records, start=1):
        try:
            item = TestCaseCreate(
                id=str(record.get("id") or f"test_{index:03d}"),
                category=str(record.get("category") or "general"),
                input=str(record["input"]),
                expected_output=record.get("expected_output"),
                evaluation_type=str(record.get("evaluation_type") or "exact_match"),
                metadata=record.get("metadata") or {},
            )
            validate_case(item)
        except (KeyError, ValueError) as exc:
            raise HTTPException(422, f"Invalid record {index}: {exc}")
        db.add(DatasetTestCase(
            dataset_id=dataset_id, external_id=item.id, category=item.category,
            input=item.input, expected_output=item.expected_output,
            evaluation_type=item.evaluation_type, extra_metadata=item.metadata,
        ))
    dataset.source_format = "jsonl" if name.endswith(".jsonl") else "csv"
    db.commit()
    return {"imported": len(records)}
