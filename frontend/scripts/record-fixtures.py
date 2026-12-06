"""Record real backend responses as test fixtures for the dashboard's API client.

Run against a local backend (with a real analytics engine behind it); it
creates models, a reference, runs and labels, and writes every response to
src/api/__fixtures__/<name>.json as {"status": ..., "body": ...}.

    python3 frontend/scripts/record-fixtures.py [backend-url]

Uses only the Python standard library. The data is synthetic and seeded, so re-recording gives the same shapes.
Ids and timestamps differ per recording; tests must not depend on them.
"""

import json
import math
import random
import sys
import time
import urllib.error
import urllib.request
import uuid
from dataclasses import dataclass
from pathlib import Path
from typing import Any

BASE = sys.argv[1] if len(sys.argv) > 1 else "http://localhost:8080"
OUT = Path(__file__).resolve().parent.parent / "src" / "api" / "__fixtures__"


@dataclass
class Response:
    status_code: int
    content: bytes

    def json(self) -> Any:
        return json.loads(self.content)


class Client:
    """The few calls this script needs: GET, JSON POST and multipart POST."""

    def __init__(self, base_url: str) -> None:
        self.base_url = base_url

    def _send(
        self, method: str, path: str, body: bytes | None, content_type: str | None
    ) -> Response:
        request = urllib.request.Request(self.base_url + path, data=body, method=method)
        if content_type:
            request.add_header("Content-Type", content_type)
        try:
            with urllib.request.urlopen(request, timeout=60) as response:
                return Response(response.status, response.read())
        except urllib.error.HTTPError as error:
            return Response(error.code, error.read())

    def get(self, path: str) -> Response:
        return self._send("GET", path, None, None)

    def post(
        self, path: str, json: Any = None, files: dict[str, tuple[str, str, str]] | None = None
    ) -> Response:
        if files is None:
            return self._send("POST", path, _json_dumps(json), "application/json")
        boundary = uuid.uuid4().hex
        parts = []
        for field, (filename, content, mime) in files.items():
            parts.append(
                f'--{boundary}\r\nContent-Disposition: form-data; name="{field}"; '
                f'filename="{filename}"\r\nContent-Type: {mime}\r\n\r\n{content}\r\n'
            )
        parts.append(f"--{boundary}--\r\n")
        return self._send(
            "POST", path, "".join(parts).encode(), f"multipart/form-data; boundary={boundary}"
        )


def _json_dumps(value: Any) -> bytes:
    return json.dumps(value).encode()


def save(name: str, response: Response) -> Any:
    body = response.json() if response.content else None
    OUT.mkdir(parents=True, exist_ok=True)
    record = {"status": response.status_code, "body": body}
    (OUT / f"{name}.json").write_text(json.dumps(record, indent=2, sort_keys=False) + "\n")
    print(f"{name}: {response.status_code}")
    return body


def rows(prefix: str, seed: int, n: int, logit_mean: float, age_mean: float, label: bool) -> str:
    rng = random.Random(seed)
    head = "application,age,region,score" + (",defaulted" if label else "")
    lines = [head]
    for i in range(n):
        score = 1 / (1 + math.exp(-(logit_mean + rng.gauss(0, 1))))
        region = rng.choices(["north", "south", "east", "west"], [4, 3, 2, 1])[0]
        line = f"{prefix}{i},{age_mean + 12 * rng.gauss(0, 1):.2f},{region},{score:.4f}"
        if label:
            line += f",{1 if rng.random() < score else 0}"
        lines.append(line)
    return "\n".join(lines) + "\n"


def wait(client: Client, run_id: str) -> None:
    for _ in range(120):
        if client.get(f"/api/v1/runs/{run_id}").json()["status"] in ("SUCCEEDED", "FAILED"):
            return
        time.sleep(0.25)
    raise SystemExit(f"run {run_id} did not finish")


def main() -> None:
    suffix = str(int(time.time()))
    client = Client(BASE)
    model = save(
        "model-created",
        client.post(
            "/api/v1/models",
            json={
                "name": f"credit-risk-{suffix}",
                "taskType": "BINARY_CLASSIFICATION",
                "targetColumn": "defaulted",
                "predictionColumn": "score",
                "recordIdColumn": "application",
            },
        ),
    )
    model_id = model["id"]
    save("model", client.get(f"/api/v1/models/{model_id}"))
    save(
        "problem-model-name-taken",
        client.post(
            "/api/v1/models",
            json={"name": model["name"], "taskType": "REGRESSION"},
        ),
    )
    save(
        "problem-invalid-request",
        client.post("/api/v1/models", json={"name": "Not A Slug", "taskType": "REGRESSION"}),
    )
    save(
        "problem-model-not-found",
        client.get("/api/v1/models/00000000-0000-0000-0000-000000000000"),
    )
    save("problem-invalid-parameter", client.get("/api/v1/models?size=0"))

    save(
        "problem-reference-required",
        client.post(
            f"/api/v1/models/{model_id}/runs",
            files={"current": ("today.csv", rows("c", 2, 50, -1, 40, False), "text/csv")},
        ),
    )
    save("problem-reference-not-found", client.get(f"/api/v1/models/{model_id}/reference"))
    save(
        "problem-invalid-csv",
        client.post(
            f"/api/v1/models/{model_id}/reference",
            files={"file": ("bad.csv", "a,a\n1,2\n", "text/csv")},
        ),
    )
    save(
        "reference-created",
        client.post(
            f"/api/v1/models/{model_id}/reference",
            files={"file": ("reference.csv", rows("r", 1, 2000, -1, 40, True), "text/csv")},
        ),
    )
    save("reference", client.get(f"/api/v1/models/{model_id}/reference"))

    # A run with drift: older applicants, higher scores.
    accepted = save(
        "run-accepted",
        client.post(
            f"/api/v1/models/{model_id}/runs",
            files={"current": ("2026-12-01.csv", rows("c", 2, 800, 0.3, 52, False), "text/csv")},
        ),
    )
    drifted_id = accepted["id"]
    wait(client, drifted_id)
    save("run-succeeded", client.get(f"/api/v1/runs/{drifted_id}"))
    save("run-features", client.get(f"/api/v1/runs/{drifted_id}/features"))
    save("run-features-drifted", client.get(f"/api/v1/runs/{drifted_id}/features?drifted=true"))
    save("problem-labels-not-found", client.get(f"/api/v1/runs/{drifted_id}/labels"))

    # Labels for most of the batch, a few unknown ids.
    rng = random.Random(9)
    lines = ["application,defaulted"]
    for i in range(700):
        lines.append(f"c{i},{1 if rng.random() < 0.6 else 0}")
    lines += [f"unknown{i},1" for i in range(5)]
    save(
        "labels-created",
        client.post(
            f"/api/v1/runs/{drifted_id}/labels",
            files={"labels": ("labels.csv", "\n".join(lines) + "\n", "text/csv")},
        ),
    )
    save("labels", client.get(f"/api/v1/runs/{drifted_id}/labels"))
    save(
        "problem-duplicate-record-ids",
        client.post(
            f"/api/v1/runs/{drifted_id}/labels",
            files={"labels": ("labels.csv", "application,defaulted\nc1,1\nc1,0\n", "text/csv")},
        ),
    )

    # A run without drift, then one that fails (prediction column missing).
    quiet = client.post(
        f"/api/v1/models/{model_id}/runs",
        files={"current": ("2026-12-02.csv", rows("d", 3, 800, -1, 40, False), "text/csv")},
    ).json()
    wait(client, quiet["id"])
    failed = client.post(
        f"/api/v1/models/{model_id}/runs",
        files={"current": ("broken.csv", "application,age\na1,41\na2,42\n", "text/csv")},
    ).json()
    wait(client, failed["id"])
    save("run-failed", client.get(f"/api/v1/runs/{failed['id']}"))
    save("problem-run-not-succeeded", client.get(f"/api/v1/runs/{failed['id']}/features"))
    save("problem-run-not-found", client.get("/api/v1/runs/00000000-0000-0000-0000-000000000000"))

    save("run-page", client.get(f"/api/v1/models/{model_id}/runs?size=20"))
    save(
        "feature-history",
        client.get(f"/api/v1/models/{model_id}/feature-history?feature=age&size=20"),
    )
    save(
        "feature-history-categorical",
        client.get(f"/api/v1/models/{model_id}/feature-history?feature=region&size=20"),
    )
    save("model-page", client.get("/api/v1/models?size=5"))


if __name__ == "__main__":
    main()
