import csv
import hashlib
import io
import json

from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.benchmark.evaluations import SUPPORTED_EVALUATION_TYPES
from app.core.auth import get_current_user
from app.core.config import get_settings
from app.core.database import get_db
from app.models.entities import BenchmarkRun, Dataset, DatasetTestCase, User
from app.schemas.datasets import DatasetCreate, DatasetUpdate, TestCaseCreate, TestCaseUpdate

router = APIRouter(prefix="/datasets", tags=["datasets"])


def validate_case(case: TestCaseCreate) -> None:
    if not case.input.strip():
        raise ValueError("input must not be empty")
    if case.evaluation_type not in SUPPORTED_EVALUATION_TYPES:
        raise ValueError(
            f"Unsupported evaluation_type '{case.evaluation_type}'. "
            f"Allowed: {', '.join(sorted(SUPPORTED_EVALUATION_TYPES))}"
        )


def _compute_dataset_hash(db: Session, dataset_id: str) -> str:
    cases = db.scalars(
        select(DatasetTestCase)
        .where(DatasetTestCase.dataset_id == dataset_id)
        .order_by(DatasetTestCase.external_id.asc())
    ).all()
    payload = [
        {
            "id": c.external_id,
            "category": c.category,
            "input": c.input,
            "expected_output": c.expected_output,
            "evaluation_type": c.evaluation_type,
            "metadata": c.extra_metadata,
        }
        for c in cases
    ]
    return hashlib.sha256(json.dumps(payload, sort_keys=True).encode("utf-8")).hexdigest()


def _bump_dataset_version(db: Session, dataset: Dataset) -> None:
    dataset.version = (dataset.version or 1) + 1
    dataset.content_hash = _compute_dataset_hash(db, dataset.id)


def _accessible_dataset(dataset: Dataset | None, user: User, *, write: bool = False) -> Dataset:
    if not dataset:
        raise HTTPException(404, "Dataset not found.")
    if write:
        if dataset.owner_id != user.id:
            raise HTTPException(403, "You do not have permission to modify this dataset.")
    else:
        if not dataset.is_public_demo and dataset.owner_id != user.id:
            raise HTTPException(404, "Dataset not found.")
    return dataset


def dataset_summaries(datasets: list[Dataset], db: Session, owner_id: str | None = None) -> list[dict]:
    if not datasets:
        return []
    ids = [d.id for d in datasets]
    counts = dict(
        db.execute(
            select(DatasetTestCase.dataset_id, func.count(DatasetTestCase.id))
            .where(DatasetTestCase.dataset_id.in_(ids))
            .group_by(DatasetTestCase.dataset_id)
        ).all()
    )
    cat_rows = db.execute(
        select(DatasetTestCase.dataset_id, DatasetTestCase.category)
        .where(DatasetTestCase.dataset_id.in_(ids))
        .distinct()
    ).all()
    categories_map: dict[str, list[str]] = {d_id: [] for d_id in ids}
    for d_id, cat in cat_rows:
        categories_map.setdefault(d_id, []).append(cat)

    return [
        {
            "id": d.id,
            "name": d.name,
            "description": d.description,
            "source_format": d.source_format,
            "version": d.version,
            "content_hash": d.content_hash,
            "is_public_demo": d.is_public_demo,
            "editable": (d.owner_id == owner_id) if owner_id is not None else (not d.is_public_demo),
            "test_case_count": int(counts.get(d.id, 0)),
            "categories": sorted(categories_map.get(d.id, [])),
            "created_at": d.created_at.isoformat(),
        }
        for d in datasets
    ]


def _single_summary(dataset: Dataset, user: User, db: Session) -> dict:
    return dataset_summaries([dataset], db, user.id)[0]


@router.post("")
def create_dataset(
    payload: DatasetCreate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    dataset = Dataset(
        owner_id=current_user.id,
        name=payload.name.strip(),
        description=payload.description,
        version=1,
    )
    db.add(dataset)
    db.flush()
    seen: set[str] = set()
    for item in payload.test_cases:
        validate_case(item)
        if item.id in seen:
            raise HTTPException(422, f"Duplicate test case id: {item.id}")
        seen.add(item.id)
        db.add(
            DatasetTestCase(
                dataset_id=dataset.id,
                external_id=item.id,
                category=item.category,
                input=item.input,
                expected_output=item.expected_output,
                evaluation_type=item.evaluation_type,
                extra_metadata=item.metadata,
            )
        )
    db.flush()
    dataset.content_hash = _compute_dataset_hash(db, dataset.id)
    db.commit()
    db.refresh(dataset)
    return _single_summary(dataset, current_user, db)


@router.get("")
def list_datasets(
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    datasets = db.scalars(
        select(Dataset)
        .where(or_(Dataset.owner_id == current_user.id, Dataset.is_public_demo.is_(True)))
        .order_by(Dataset.created_at.desc())
        .limit(limit)
        .offset(offset)
    ).all()
    return dataset_summaries(datasets, db, current_user.id)


@router.get("/{dataset_id}")
def get_dataset(
    dataset_id: str,
    limit: int = Query(default=100, ge=1, le=500),
    offset: int = Query(default=0, ge=0),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    dataset = _accessible_dataset(db.get(Dataset, dataset_id), current_user, write=False)
    cases = db.scalars(
        select(DatasetTestCase)
        .where(DatasetTestCase.dataset_id == dataset_id)
        .order_by(DatasetTestCase.created_at.asc(), DatasetTestCase.external_id.asc())
        .limit(limit)
        .offset(offset)
    ).all()
    response = _single_summary(dataset, current_user, db)
    response["test_cases"] = [
        {
            "case_id": c.id,
            "id": c.external_id,
            "category": c.category,
            "input": c.input,
            "expected_output": c.expected_output,
            "evaluation_type": c.evaluation_type,
            "metadata": c.extra_metadata,
        }
        for c in cases
    ]
    return response


@router.patch("/{dataset_id}")
def update_dataset(
    dataset_id: str,
    payload: DatasetUpdate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    dataset = _accessible_dataset(db.get(Dataset, dataset_id), current_user, write=True)
    if payload.name is not None:
        dataset.name = payload.name.strip()
    if payload.description is not None:
        dataset.description = payload.description
    db.commit()
    db.refresh(dataset)
    return _single_summary(dataset, current_user, db)


@router.delete("/{dataset_id}")
def delete_dataset(
    dataset_id: str,
    force: bool = Query(default=False),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    dataset = _accessible_dataset(db.get(Dataset, dataset_id), current_user, write=True)
    run_count = db.scalar(select(func.count(BenchmarkRun.id)).where(BenchmarkRun.dataset_id == dataset_id)) or 0
    if run_count > 0 and not force:
        raise HTTPException(
            409,
            f"Dataset is referenced by {run_count} benchmark run(s). Pass ?force=true to delete it (historical run snapshots will be preserved).",
        )
    db.delete(dataset)
    db.commit()
    return {"deleted": True, "unlinked_runs": int(run_count)}


@router.post("/{dataset_id}/cases")
def add_test_case(
    dataset_id: str,
    payload: TestCaseCreate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    dataset = _accessible_dataset(db.get(Dataset, dataset_id), current_user, write=True)
    validate_case(payload)
    dup = db.scalar(
        select(DatasetTestCase).where(
            DatasetTestCase.dataset_id == dataset_id,
            DatasetTestCase.external_id == payload.id,
        )
    )
    if dup:
        raise HTTPException(409, f"Test case id '{payload.id}' already exists in this dataset.")
    case = DatasetTestCase(
        dataset_id=dataset_id,
        external_id=payload.id,
        category=payload.category,
        input=payload.input,
        expected_output=payload.expected_output,
        evaluation_type=payload.evaluation_type,
        extra_metadata=payload.metadata,
    )
    db.add(case)
    db.flush()
    _bump_dataset_version(db, dataset)
    db.commit()
    db.refresh(case)
    return {
        "case_id": case.id,
        "id": case.external_id,
        "category": case.category,
        "input": case.input,
        "expected_output": case.expected_output,
        "evaluation_type": case.evaluation_type,
        "metadata": case.extra_metadata,
        "dataset_version": dataset.version,
    }


@router.patch("/{dataset_id}/cases/{case_id}")
def update_test_case(
    dataset_id: str,
    case_id: str,
    payload: TestCaseUpdate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    dataset = _accessible_dataset(db.get(Dataset, dataset_id), current_user, write=True)
    case = db.get(DatasetTestCase, case_id)
    if not case or case.dataset_id != dataset_id:
        raise HTTPException(404, "Test case not found.")
    if payload.evaluation_type is not None:
        if payload.evaluation_type not in SUPPORTED_EVALUATION_TYPES:
            raise HTTPException(422, f"Unsupported evaluation_type: {payload.evaluation_type}")
        case.evaluation_type = payload.evaluation_type
    if payload.category is not None:
        case.category = payload.category
    if payload.input is not None:
        if not payload.input.strip():
            raise HTTPException(422, "input must not be empty")
        case.input = payload.input
    if payload.expected_output is not None:
        case.expected_output = payload.expected_output
    if payload.metadata is not None:
        case.extra_metadata = payload.metadata
    db.flush()
    _bump_dataset_version(db, dataset)
    db.commit()
    db.refresh(case)
    return {
        "case_id": case.id,
        "id": case.external_id,
        "category": case.category,
        "input": case.input,
        "expected_output": case.expected_output,
        "evaluation_type": case.evaluation_type,
        "metadata": case.extra_metadata,
        "dataset_version": dataset.version,
    }


@router.delete("/{dataset_id}/cases/{case_id}")
def delete_test_case(
    dataset_id: str,
    case_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    dataset = _accessible_dataset(db.get(Dataset, dataset_id), current_user, write=True)
    case = db.get(DatasetTestCase, case_id)
    if not case or case.dataset_id != dataset_id:
        raise HTTPException(404, "Test case not found.")
    db.delete(case)
    db.flush()
    _bump_dataset_version(db, dataset)
    db.commit()
    return {"deleted": True, "dataset_version": dataset.version}


def _parse_metadata(raw_metadata: object, row_index: int) -> dict:
    if raw_metadata is None or raw_metadata == "":
        return {}
    if isinstance(raw_metadata, dict):
        return raw_metadata
    if isinstance(raw_metadata, str):
        stripped = raw_metadata.strip()
        if not stripped:
            return {}
        try:
            parsed = json.loads(stripped)
        except json.JSONDecodeError as exc:
            raise HTTPException(422, f"Invalid JSON in metadata on record {row_index}: {exc.msg}") from exc
        if not isinstance(parsed, dict):
            raise HTTPException(422, f"Metadata on record {row_index} must be a JSON object.")
        return parsed
    raise HTTPException(422, f"Metadata on record {row_index} must be a JSON object or JSON string.")


@router.post("/{dataset_id}/upload")
async def upload_dataset(
    dataset_id: str,
    file: UploadFile = File(...),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    dataset = _accessible_dataset(db.get(Dataset, dataset_id), current_user, write=True)
    settings = get_settings()
    content = await file.read(settings.upload_max_bytes + 1)
    if len(content) > settings.upload_max_bytes:
        raise HTTPException(413, f"Upload exceeds size limit ({settings.upload_max_bytes} bytes).")
    try:
        text = content.decode("utf-8-sig")
    except UnicodeDecodeError as exc:
        raise HTTPException(422, f"File must be valid UTF-8 text: {exc.reason}") from exc

    name = (file.filename or "").lower()
    records: list[dict] = []
    source_format = "jsonl"
    try:
        if name.endswith(".jsonl"):
            source_format = "jsonl"
            for line_no, line in enumerate(text.splitlines(), start=1):
                if not line.strip():
                    continue
                obj = json.loads(line)
                if not isinstance(obj, dict):
                    raise HTTPException(422, f"JSONL line {line_no} must be a JSON object.")
                records.append(obj)
        elif name.endswith(".json"):
            source_format = "json"
            parsed = json.loads(text)
            if isinstance(parsed, list):
                records = parsed
            elif isinstance(parsed, dict) and isinstance(parsed.get("test_cases"), list):
                records = parsed["test_cases"]
            else:
                raise HTTPException(422, "JSON upload must be an array of test cases or an object with a 'test_cases' array.")
            for idx, obj in enumerate(records, start=1):
                if not isinstance(obj, dict):
                    raise HTTPException(422, f"JSON record {idx} must be an object.")
        elif name.endswith(".csv"):
            source_format = "csv"
            reader = csv.DictReader(io.StringIO(text))
            if not reader.fieldnames or "input" not in reader.fieldnames:
                raise HTTPException(422, "CSV file must contain an 'input' header column.")
            for row_no, row in enumerate(reader, start=1):
                if None in row:
                    raise HTTPException(422, f"Malformed CSV row {row_no}: unexpected extra column(s).")
                if not any(v and str(v).strip() for v in row.values()):
                    continue
                records.append(row)
        else:
            raise HTTPException(415, "Only CSV, JSON, and JSONL uploads are supported.")
    except json.JSONDecodeError as exc:
        raise HTTPException(422, f"Malformed JSON/JSONL: {exc.msg}") from exc

    if not records:
        raise HTTPException(422, "Uploaded file contains no test case records.")
    if len(records) > settings.max_upload_rows:
        raise HTTPException(413, f"Upload exceeds max row limit ({settings.max_upload_rows}).")

    existing_ids = set(
        db.scalars(select(DatasetTestCase.external_id).where(DatasetTestCase.dataset_id == dataset_id)).all()
    )
    seen_in_file: set[str] = set()
    duplicate_ids: list[str] = []
    to_insert: list[DatasetTestCase] = []

    for index, record in enumerate(records, start=1):
        raw_input = record.get("input")
        if raw_input is None or not str(raw_input).strip():
            raise HTTPException(422, f"Invalid record {index}: 'input' is required and must not be empty.")
        raw_id = record.get("id")
        ext_id = str(raw_id).strip() if raw_id not in (None, "") else f"test_{index:04d}"
        if ext_id in seen_in_file or ext_id in existing_ids:
            duplicate_ids.append(ext_id)
            continue
        seen_in_file.add(ext_id)

        meta = _parse_metadata(record.get("metadata"), index)
        try:
            item = TestCaseCreate(
                id=ext_id,
                category=str(record.get("category") or "general").strip() or "general",
                input=str(raw_input),
                expected_output=(str(record["expected_output"]) if record.get("expected_output") not in (None, "") else None),
                evaluation_type=str(record.get("evaluation_type") or "exact_match").strip() or "exact_match",
                metadata=meta,
            )
            validate_case(item)
        except ValueError as exc:
            raise HTTPException(422, f"Invalid record {index}: {exc}") from exc

        to_insert.append(
            DatasetTestCase(
                dataset_id=dataset_id,
                external_id=item.id,
                category=item.category,
                input=item.input,
                expected_output=item.expected_output,
                evaluation_type=item.evaluation_type,
                extra_metadata=item.metadata,
            )
        )

    if duplicate_ids:
        sample = ", ".join(duplicate_ids[:10])
        raise HTTPException(409, f"Duplicate test case ID(s) detected: {sample}")

    db.add_all(to_insert)
    dataset.source_format = source_format
    db.flush()
    _bump_dataset_version(db, dataset)
    db.commit()
    return {"imported": len(to_insert), "dataset_version": dataset.version, "content_hash": dataset.content_hash}
