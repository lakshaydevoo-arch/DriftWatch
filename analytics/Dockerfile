# syntax=docker/dockerfile:1
#
# The DriftWatch analytics engine. Build from this directory:
#
#   docker build -t driftwatch-analytics analytics
#
# Two stages: dependencies and the package are installed into a virtual
# environment in the build stage, and only that environment is copied into
# the runtime stage (no pip cache, no build tools). Base images are pinned
# by digest; the tag next to each digest is for humans.

ARG PYTHON_IMAGE=python:3.14-slim-trixie@sha256:f57c4c23b985d95deea5bc5249e2f9c8a512b4cc9d5d3fd31900cbd2f5f0a604

FROM ${PYTHON_IMAGE} AS build
ENV PIP_DISABLE_PIP_VERSION_CHECK=1 \
    PIP_NO_CACHE_DIR=1
RUN python -m venv /opt/venv
ENV PATH=/opt/venv/bin:$PATH
WORKDIR /src
# Runtime dependencies only, every one pinned with its hashes (requirements.lock).
COPY requirements.lock ./
RUN pip install --require-hashes --only-binary=:all: -r requirements.lock
COPY pyproject.toml README.md ./
COPY src ./src
RUN pip install --no-deps . && pip check

FROM ${PYTHON_IMAGE}
ENV PATH=/opt/venv/bin:$PATH \
    PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1
# A fixed, unprivileged user: the engine needs no write access anywhere.
RUN groupadd --system --gid 10001 driftwatch \
 && useradd --system --uid 10001 --gid driftwatch --no-create-home --shell /usr/sbin/nologin driftwatch
COPY --from=build /opt/venv /opt/venv
USER 10001:10001
EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
    CMD ["python", "-c", "import urllib.request,sys; sys.exit(urllib.request.urlopen('http://127.0.0.1:8000/health', timeout=4).status != 200)"]
CMD ["uvicorn", "driftwatch_analytics.main:app", "--host", "0.0.0.0", "--port", "8000"]
