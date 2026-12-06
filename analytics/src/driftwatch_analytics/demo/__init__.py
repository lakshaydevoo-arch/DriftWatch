"""Demo data for a running DriftWatch stack.

``python -m driftwatch_analytics.demo`` registers two models, their reference
data, a series of weekly batches that drift in known ways, and ground-truth
labels, through the backend's public API. Every number the dashboard then
shows is computed by the backend and this engine from that data; nothing is
hardcoded. The data comes from the seeded synthetic generator, so every run
of the demo produces the same datasets.

Runs inside the analytics container (``docker compose exec analytics python -m
driftwatch_analytics.demo``), where the generator is installed; it needs
nothing on the host.
"""
