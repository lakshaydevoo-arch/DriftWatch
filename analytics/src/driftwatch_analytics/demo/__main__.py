"""Seed a running DriftWatch stack with the demo models and their weekly data.

    docker compose exec analytics python -m driftwatch_analytics.demo

Talks to the backend at --url (default http://backend:8080, its address on
the Compose network). Each model is created only if no model of that name
exists yet, so running the demo twice changes nothing the second time.
"""

import argparse
import sys
from typing import Any

import pandas as pd

from driftwatch_analytics.demo.client import ApiError, BackendClient
from driftwatch_analytics.demo.scenarios import SCENARIOS, Scenario


def _csv(df: pd.DataFrame) -> bytes:
    return df.to_csv(index=False).encode()


def _model_exists(client: BackendClient, name: str) -> bool:
    page = 0
    while True:
        response = client.get(f"/api/v1/models?page={page}&size=100")
        if response.status != 200:
            raise ApiError("listing models", response)
        if any(model["name"] == name for model in response.body["items"]):
            return True
        page += 1
        if page >= response.body["totalPages"]:
            return False


def _summary(run: dict[str, Any]) -> str:
    if run["status"] != "SUCCEEDED":
        error = run.get("error") or {}
        return f"{run['status']}: {error.get('message', 'no reason given')}"
    summary = run["result"]["summary"]
    return f"drift share {summary['drift_share']:.0%}" + (
        " - dataset drift" if summary.get("dataset_drift") else ""
    )


def seed(client: BackendClient, scenario: Scenario) -> None:
    if _model_exists(client, scenario.name):
        print(f"{scenario.name}: already exists, skipped")
        return
    created = client.post_json("/api/v1/models", scenario.model_request())
    if created.status != 201:
        raise ApiError(f"creating {scenario.name}", created)
    model_id = created.body["id"]
    print(f"{scenario.name}: model {model_id}")

    reference = client.post_file(
        f"/api/v1/models/{model_id}/reference", "file", "reference.csv", _csv(scenario.reference)
    )
    if reference.status != 201:
        raise ApiError(f"registering the reference of {scenario.name}", reference)
    print(f"  reference: {len(scenario.reference)} rows")

    for batch in scenario.batches:
        accepted = client.post_file(
            f"/api/v1/models/{model_id}/runs", "current", batch.filename, _csv(batch.current)
        )
        if accepted.status != 202:
            raise ApiError(f"submitting {batch.filename}", accepted)
        run = client.wait_for_run(accepted.body["id"])
        line = f"  {batch.filename}: {_summary(run)}"
        if batch.labels is not None and run["status"] == "SUCCEEDED":
            labels = client.post_file(
                f"/api/v1/runs/{run['id']}/labels", "labels", "labels.csv", _csv(batch.labels)
            )
            if labels.status != 201:
                raise ApiError(f"uploading labels for {batch.filename}", labels)
            if labels.body["degradation"] and labels.body["degradation"]["degraded"]:
                line += "; performance degraded"
        print(line)
        print(f"    {batch.story}")


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        prog="python -m driftwatch_analytics.demo",
        description="Seed a running DriftWatch stack with demo models and weekly data.",
    )
    parser.add_argument(
        "--url",
        default="http://backend:8080",
        help="backend base URL (default: %(default)s, its address inside Compose)",
    )
    args = parser.parse_args(argv)
    client = BackendClient(args.url)
    try:
        for build in SCENARIOS:
            seed(client, build())
    except (ApiError, TimeoutError, OSError) as error:
        print(f"demo failed: {error}", file=sys.stderr)
        return 1
    print("Done. Open the dashboard to explore the models.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
