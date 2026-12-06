from typing import Any

import pandas as pd
import pytest

from driftwatch_analytics.demo.__main__ import seed
from driftwatch_analytics.demo.client import ApiError, BackendClient, Response
from driftwatch_analytics.demo.scenarios import Batch, Scenario


def _scenario() -> Scenario:
    reference = pd.DataFrame({"id": ["r1"], "x": [1.0], "p": [0.5], "y": [1]})
    ok = Batch("week-01.csv", "Stable.", reference[["id", "x", "p"]], reference[["id", "y"]])
    unlabelled = Batch("week-02.csv", "No labels yet.", reference[["id", "x", "p"]], None)
    broken = Batch("week-03.csv", "Broken.", reference[["id", "x"]], reference[["id", "y"]])
    return Scenario("demo-model", "REGRESSION", "id", "p", "y", reference, (ok, unlabelled, broken))


class FakeBackend(BackendClient):
    """Records requests and answers like the backend would."""

    def __init__(self, existing: tuple[str, ...] = (), fail_on: str | None = None) -> None:
        super().__init__("http://backend.invalid")
        self.existing = existing
        self.fail_on = fail_on
        self.requests: list[str] = []
        self.files: dict[str, bytes] = {}

    def get(self, path: str) -> Response:
        self.requests.append(f"GET {path}")
        items = [{"name": name} for name in self.existing]
        return Response(200, {"items": items, "totalPages": 1})

    def post_json(self, path: str, payload: Any) -> Response:
        self.requests.append(f"POST {path}")
        return Response(201, {"id": "m1"})

    def post_file(self, path: str, field: str, filename: str, content: bytes) -> Response:
        self.requests.append(f"POST {path} {filename}")
        self.files[filename] = content
        if self.fail_on and self.fail_on in filename:
            return Response(422, {"type": "urn:driftwatch:problem:invalid-csv"})
        if path.endswith("/runs"):
            return Response(202, {"id": filename})
        return Response(201, {"degradation": None})

    def wait_for_run(self, run_id: str, timeout: float = 600.0) -> dict[str, Any]:
        failed = run_id == "week-03.csv"
        return {
            "id": run_id,
            "status": "FAILED" if failed else "SUCCEEDED",
            "error": {"message": "missing columns"} if failed else None,
            "result": None if failed else {"summary": {"drift_share": 0.0, "dataset_drift": False}},
        }


def test_seeds_the_model_reference_runs_and_labels() -> None:
    backend = FakeBackend()

    seed(backend, _scenario())

    posts = [request for request in backend.requests if request.startswith("POST")]
    assert posts == [
        "POST /api/v1/models",
        "POST /api/v1/models/m1/reference reference.csv",
        "POST /api/v1/models/m1/runs week-01.csv",
        "POST /api/v1/runs/week-01.csv/labels labels.csv",
        "POST /api/v1/models/m1/runs week-02.csv",
        "POST /api/v1/models/m1/runs week-03.csv",
    ]
    assert backend.files["reference.csv"].decode().splitlines() == ["id,x,p,y", "r1,1.0,0.5,1"]


def test_skips_a_model_that_already_exists(capsys: pytest.CaptureFixture[str]) -> None:
    backend = FakeBackend(existing=("demo-model",))

    seed(backend, _scenario())

    assert not any(request.startswith("POST") for request in backend.requests)
    assert "already exists" in capsys.readouterr().out


def test_stops_at_the_first_refused_upload() -> None:
    backend = FakeBackend(fail_on="reference")

    with pytest.raises(ApiError, match="HTTP 422"):
        seed(backend, _scenario())
    assert not any("/runs" in request for request in backend.requests)
