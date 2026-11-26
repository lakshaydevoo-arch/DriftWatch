"""Performance monitoring: join late labels, score them, compare to a baseline (design §6)."""

from driftwatch_analytics.performance.baseline import PerformanceBaseline, reference_baseline
from driftwatch_analytics.performance.degradation import (
    Degradation,
    DegradationStatus,
    MetricComparison,
    compare_to_baseline,
)
from driftwatch_analytics.performance.join import JoinError, JoinReport, JoinResult, join_labels
from driftwatch_analytics.performance.metrics import (
    MetricsStatus,
    PerformanceConfig,
    PerformanceMetrics,
    compute_metrics,
)

__all__ = [
    "Degradation",
    "DegradationStatus",
    "JoinError",
    "JoinReport",
    "JoinResult",
    "MetricComparison",
    "MetricsStatus",
    "PerformanceBaseline",
    "PerformanceConfig",
    "PerformanceMetrics",
    "compare_to_baseline",
    "compute_metrics",
    "join_labels",
    "reference_baseline",
]
