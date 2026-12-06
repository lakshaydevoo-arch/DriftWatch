"""A minimal client for the backend API: JSON and multipart requests.

Standard library only, so the demo adds no dependency to the engine.
"""

import json
import time
import urllib.error
import urllib.request
import uuid
from dataclasses import dataclass
from typing import Any

FINISHED = ("SUCCEEDED", "FAILED")


@dataclass(frozen=True)
class Response:
    status: int
    body: Any


class ApiError(RuntimeError):
    def __init__(self, what: str, response: Response) -> None:
        super().__init__(f"{what}: HTTP {response.status}: {response.body}")
        self.response = response


class BackendClient:
    def __init__(self, base_url: str, timeout: float = 300.0) -> None:
        self.base_url = base_url.rstrip("/")
        self.timeout = timeout

    def _send(
        self, method: str, path: str, body: bytes | None, content_type: str | None
    ) -> Response:
        request = urllib.request.Request(self.base_url + path, data=body, method=method)
        if content_type:
            request.add_header("Content-Type", content_type)
        request.add_header("Accept", "application/json")
        try:
            with urllib.request.urlopen(request, timeout=self.timeout) as response:
                raw = response.read()
                return Response(response.status, json.loads(raw) if raw else None)
        except urllib.error.HTTPError as error:
            raw = error.read()
            try:
                parsed: Any = json.loads(raw) if raw else None
            except ValueError:
                parsed = raw.decode(errors="replace")
            return Response(error.code, parsed)

    def get(self, path: str) -> Response:
        return self._send("GET", path, None, None)

    def post_json(self, path: str, payload: Any) -> Response:
        return self._send("POST", path, json.dumps(payload).encode(), "application/json")

    def post_file(self, path: str, field: str, filename: str, content: bytes) -> Response:
        boundary = uuid.uuid4().hex
        body = (
            (
                f"--{boundary}\r\n"
                f'Content-Disposition: form-data; name="{field}"; filename="{filename}"\r\n'
                "Content-Type: text/csv\r\n\r\n"
            ).encode()
            + content
            + f"\r\n--{boundary}--\r\n".encode()
        )
        return self._send("POST", path, body, f"multipart/form-data; boundary={boundary}")

    def wait_for_run(self, run_id: str, timeout: float = 600.0) -> dict[str, Any]:
        """Polls a run until it has finished, and returns it."""
        deadline = time.monotonic() + timeout
        while True:
            response = self.get(f"/api/v1/runs/{run_id}")
            if response.status != 200:
                raise ApiError(f"reading run {run_id}", response)
            run: dict[str, Any] = response.body
            if run["status"] in FINISHED:
                return run
            if time.monotonic() > deadline:
                raise TimeoutError(f"run {run_id} still {run['status']} after {timeout:.0f}s")
            time.sleep(0.5)
