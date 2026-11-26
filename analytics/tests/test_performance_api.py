"""POST /v1/performance: joining labels over HTTP."""

import json
from typing import Any

import pytest
from fastapi.testclient import TestClient

from driftwatch_analytics import ENGINE_VERSION
from driftwatch_analytics.main import create_app
from driftwatch_analytics.settings import Settings

REFERENCE = "id,x,score,label\n" + "".join(
    f"r{i},{i * 1.5},{(i % 10) / 10 + 0.05:.2f},{i % 2}\n" for i in range(200)
)
OPTIONS = {
    "task_type": "binary_classification",
    "prediction_column": "score",
    "target_column": "label",
    "record_id_column": "id",
}


@pytest.fixture(scope="module")
def client() -> Any:
    with TestClient(create_app(Settings())) as test_client:
        yield test_client


def _profile(client: TestClient, options: dict[str, Any]) -> bytes:
    response = client.post(
        "/v1/profile",
        files={"file": ("ref.csv", REFERENCE.encode(), "text/csv")},
        data={"options": json.dumps(options)},
    )
    assert response.status_code == 200, response.text
    return json.dumps(response.json()["profile"]).encode()


@pytest.fixture(scope="module")
def profile(client: TestClient) -> bytes:
    return _profile(client, OPTIONS)


def _post(client: TestClient, profile: bytes, current: str, labels: str) -> Any:
    return client.post(
        "/v1/performance",
        files={
            "profile": ("profile.json", profile, "application/json"),
            "current": ("current.csv", current.encode(), "text/csv"),
            "labels": ("labels.csv", labels.encode(), "text/csv"),
        },
    )


CURRENT = "id,x,score\na,1,0.2\nb,2,0.8\nc,3,0.5\nd,4,0.9\n"


def test_the_join_report_is_returned(client: TestClient, profile: bytes) -> None:
    response = _post(client, profile, CURRENT, "id,label\nb,1\na,0\nzzz,1\n")

    assert response.status_code == 200, response.text
    body = response.json()
    assert body["engine_version"] == body["profile_engine_version"] == ENGINE_VERSION
    assert body["join"] == {
        "n_current_rows": 4,
        "n_label_rows": 3,
        "n_current_without_id": 0,
        "n_labels_without_id": 0,
        "n_matched": 2,
        "n_missing_labels": 0,
        "n_invalid_labels": 0,
        "n_joined": 2,
        "n_unmatched_labels": 1,
        "join_rate": 0.5,
    }


def test_the_profile_marks_the_record_id(profile: bytes) -> None:
    columns = {c["name"]: c for c in json.loads(profile)["dataset_schema"]["columns"]}

    assert columns["id"]["role"] == "record_id"
    assert columns["id"]["excluded"] == "record_id"
    assert "id" not in json.loads(profile)["features"]


def test_drift_does_not_need_or_warn_about_the_record_id(
    client: TestClient, profile: bytes
) -> None:
    current = "x,score\n" + "".join(f"{i},{(i % 10) / 10 + 0.05:.2f}\n" for i in range(100))
    response = client.post(
        "/v1/drift",
        files={
            "profile": ("profile.json", profile, "application/json"),
            "current": ("current.csv", current.encode(), "text/csv"),
        },
    )

    assert response.status_code == 200, response.text
    # Drift still runs; the warning says what the missing id costs.
    [issue] = response.json()["issues"]
    assert issue["code"] == "missing_excluded_column"
    assert issue["severity"] == "warning"
    assert "labels cannot be joined" in issue["message"]


def _problem(response: Any, kind: str) -> dict[str, Any]:
    assert response.status_code == 422, response.text
    assert response.headers["content-type"].startswith("application/problem+json")
    body: dict[str, Any] = response.json()
    assert body["type"] == f"urn:driftwatch:problem:{kind}"
    return body


def test_duplicate_ids_are_rejected(client: TestClient, profile: bytes) -> None:
    body = _problem(_post(client, profile, CURRENT, "id,label\na,1\na,0\n"), "duplicate-record-ids")

    assert body["errors"] == [{"part": "labels", "n_duplicated_ids": 1}]


def test_labels_without_the_target_column_are_rejected(client: TestClient, profile: bytes) -> None:
    body = _problem(_post(client, profile, CURRENT, "id,outcome\na,1\n"), "schema-mismatch")

    assert body["errors"] == [{"part": "labels", "column": "label"}]


def test_a_profile_without_roles_cannot_join(client: TestClient) -> None:
    plain = _profile(client, {})

    body = _problem(_post(client, plain, CURRENT, "id,label\na,1\n"), "labels-not-configured")

    assert body["errors"] == [{"missing": "target_column"}, {"missing": "record_id_column"}]


def test_a_broken_labels_csv_is_invalid_csv(client: TestClient, profile: bytes) -> None:
    _problem(_post(client, profile, CURRENT, "id,label\na,1,extra\n"), "invalid-csv")


def test_a_missing_labels_part_is_invalid_request(client: TestClient, profile: bytes) -> None:
    response = client.post(
        "/v1/performance",
        files={
            "profile": ("profile.json", profile, "application/json"),
            "current": ("current.csv", CURRENT.encode(), "text/csv"),
        },
    )

    _problem(response, "invalid-request")


def _scored_batch(n: int) -> tuple[str, str]:
    """A batch of n scored rows and labels for all of them (half right at 0.5)."""
    rows = [(f"c{i}", (i % 10) / 10 + 0.05, i % 2) for i in range(n)]
    current = "id,x,score\n" + "".join(f"{r},{i},{s:.2f}\n" for i, (r, s, _) in enumerate(rows))
    labels = "id,label\n" + "".join(f"{r},{y}\n" for r, _, y in rows)
    return current, labels


def test_metrics_are_computed_on_the_joined_rows(client: TestClient, profile: bytes) -> None:
    current, labels = _scored_batch(100)

    body = _post(client, profile, current, labels).json()

    metrics = body["metrics"]
    assert metrics["status"] == "evaluated"
    assert metrics["task_type"] == "binary_classification"
    assert metrics["positive_label"] == "true"
    assert metrics["n_evaluated"] == 100
    assert set(metrics["metrics"]) == {"accuracy", "precision", "recall", "f1", "roc_auc"}
    assert body["config"] == {
        "min_evaluated": 30,
        "probability_threshold": 0.5,
        "positive_label": None,
        "degradation_tolerance": 0.05,
    }


def test_few_joined_rows_give_no_metrics(client: TestClient, profile: bytes) -> None:
    metrics = _post(client, profile, CURRENT, "id,label\na,1\nb,0\n").json()["metrics"]

    assert metrics["status"] == "insufficient_data"
    assert metrics["metrics"] == {}


def test_a_config_changes_the_rules(client: TestClient, profile: bytes) -> None:
    current, labels = _scored_batch(10)
    response = client.post(
        "/v1/performance",
        files={
            "profile": ("profile.json", profile, "application/json"),
            "current": ("current.csv", current.encode(), "text/csv"),
            "labels": ("labels.csv", labels.encode(), "text/csv"),
        },
        data={"config": json.dumps({"min_evaluated": 5, "probability_threshold": 0.9})},
    )

    assert response.json()["metrics"]["status"] == "evaluated"
    assert response.json()["config"]["probability_threshold"] == 0.9


def test_an_invalid_config_is_rejected(client: TestClient, profile: bytes) -> None:
    current, labels = _scored_batch(10)
    response = client.post(
        "/v1/performance",
        files={
            "profile": ("profile.json", profile, "application/json"),
            "current": ("current.csv", current.encode(), "text/csv"),
            "labels": ("labels.csv", labels.encode(), "text/csv"),
        },
        data={"config": json.dumps({"probability_threshold": 1.5})},
    )

    _problem(response, "invalid-config")


# --- baseline and degradation (3.4)


def _batch_like_reference(n: int, flip_labels: bool = False) -> tuple[str, str]:
    """Rows built exactly like REFERENCE (same scores and labels), optionally with every
    label flipped, which makes the model look much worse."""
    current = "id,x,score\n" + "".join(
        f"c{i},{i * 1.5},{(i % 10) / 10 + 0.05:.2f}\n" for i in range(n)
    )
    labels = "id,label\n" + "".join(
        f"c{i},{(1 - i % 2) if flip_labels else i % 2}\n" for i in range(n)
    )
    return current, labels


def test_the_profile_carries_the_reference_baseline(profile: bytes) -> None:
    baseline = json.loads(profile)["performance_baseline"]

    assert baseline["config"]["degradation_tolerance"] == 0.05
    assert baseline["metrics"]["status"] == "evaluated"
    assert baseline["metrics"]["n_evaluated"] == 200
    assert set(baseline["metrics"]["metrics"]) == {
        "accuracy",
        "precision",
        "recall",
        "f1",
        "roc_auc",
    }


def test_a_batch_as_good_as_the_reference_is_not_degraded(
    client: TestClient, profile: bytes
) -> None:
    current, labels = _batch_like_reference(200)

    degradation = _post(client, profile, current, labels).json()["degradation"]

    assert degradation["status"] == "compared"
    assert degradation["degraded"] is False
    assert {c["metric"] for c in degradation["metrics"]} == {
        "accuracy",
        "precision",
        "recall",
        "f1",
        "roc_auc",
    }
    assert all(c["relative_change"] == pytest.approx(0) for c in degradation["metrics"])


def test_a_much_worse_batch_is_degraded(client: TestClient, profile: bytes) -> None:
    current, labels = _batch_like_reference(200, flip_labels=True)

    degradation = _post(client, profile, current, labels).json()["degradation"]

    assert degradation["degraded"] is True
    accuracy = next(c for c in degradation["metrics"] if c["metric"] == "accuracy")
    assert accuracy["current"] < accuracy["baseline"]
    assert accuracy["degraded"] is True


def test_without_config_the_baselines_rules_are_used(client: TestClient) -> None:
    options = {**OPTIONS, "performance": {"probability_threshold": 0.3}}
    profile = _profile(client, options)
    current, labels = _batch_like_reference(100)

    body = _post(client, profile, current, labels).json()

    assert body["config"]["probability_threshold"] == 0.3
    assert body["degradation"]["status"] == "compared"


def test_a_different_threshold_is_not_comparable(client: TestClient, profile: bytes) -> None:
    current, labels = _batch_like_reference(100)
    response = client.post(
        "/v1/performance",
        files={
            "profile": ("profile.json", profile, "application/json"),
            "current": ("current.csv", current.encode(), "text/csv"),
            "labels": ("labels.csv", labels.encode(), "text/csv"),
        },
        data={"config": json.dumps({"probability_threshold": 0.7})},
    )

    degradation = response.json()["degradation"]
    assert degradation["status"] == "not_comparable"
    assert "threshold" in degradation["reason"]


def test_a_reference_without_predictions_has_no_baseline(client: TestClient) -> None:
    profile = _profile(
        client,
        {"task_type": "binary_classification", "target_column": "label", "record_id_column": "id"},
    )
    assert json.loads(profile)["performance_baseline"] is None
    current, labels = _batch_like_reference(50)

    body = _post(client, profile, current, labels).json()

    assert body["degradation"]["status"] == "no_baseline"
    assert body["metrics"]["status"] == "unavailable"


def test_profiles_without_a_baseline_field_still_work(client: TestClient, profile: bytes) -> None:
    stored = json.loads(profile)
    del stored["performance_baseline"]
    current, labels = _batch_like_reference(50)

    body = _post(client, json.dumps(stored).encode(), current, labels).json()

    assert body["degradation"]["status"] == "no_baseline"
    assert body["metrics"]["status"] == "evaluated"
