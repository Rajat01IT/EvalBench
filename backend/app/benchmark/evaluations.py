import json
import re


def evaluate(evaluation_type: str, expected: str | None, output: str) -> dict:
    if evaluation_type == "exact_match":
        passed = expected is not None and output.strip() == expected.strip()
        score = 1.0 if passed else 0.0
    elif evaluation_type == "contains":
        passed = expected is not None and expected.lower() in output.lower()
        score = 1.0 if passed else 0.0
    elif evaluation_type == "keyword_match":
        keywords = [item.strip().lower() for item in (expected or "").split(",") if item.strip()]
        matches = sum(1 for keyword in keywords if keyword in output.lower())
        score = matches / len(keywords) if keywords else 0.0
        passed = bool(keywords) and matches == len(keywords)
    elif evaluation_type == "numeric_tolerance":
        numbers_out = re.findall(r"-?\d+(?:\.\d+)?", output)
        numbers_exp = re.findall(r"-?\d+(?:\.\d+)?", expected or "")
        if not numbers_out or not numbers_exp:
            passed, score = False, 0.0
        else:
            expected_number, actual_number = float(numbers_exp[-1]), float(numbers_out[-1])
            tolerance = abs(expected_number) * 0.01
            passed = abs(actual_number - expected_number) <= tolerance
            score = 1.0 if passed else 0.0
    elif evaluation_type == "json_validation":
        try:
            parsed = json.loads(output)
            if expected:
                json.loads(expected)
            passed, score = True, 1.0
        except (json.JSONDecodeError, TypeError):
            passed, score = False, 0.0
            parsed = None
    else:
        return {"score": None, "passed": None, "explanation": "Evaluation type unavailable or judge required"}
    return {"score": score, "passed": passed, "explanation": f"{evaluation_type} evaluation"}
