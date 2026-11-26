"""Performance degradation: a batch's metrics against the reference baseline (design §6).

A metric is **degraded** when it is worse than the baseline by more than
``tolerance`` (default 5%) *relative to the baseline*:

- higher is better (accuracy, precision, recall, F1, ROC AUC, R²):
  ``(baseline - current) / |baseline|``
- lower is better (MAE, RMSE): ``(current - baseline) / |baseline|``

``relative_change`` is reported with this sign (positive = worse). A metric
whose baseline is 0, or that is undefined on either side, is not judged
(``degraded`` is ``None``, with a note). The batch is degraded if any metric
is.

Comparison needs like for like: both sides evaluated, the same task, and the
same probability threshold and positive class (otherwise the metrics measure
different things and the status is ``not_comparable``). No confidence
intervals yet (#19): on small joined subsets a 5% change can be noise.
"""

from enum import StrEnum

from pydantic import BaseModel, ConfigDict, Field

from driftwatch_analytics.performance.baseline import PerformanceBaseline
from driftwatch_analytics.performance.metrics import (
    MetricsStatus,
    PerformanceConfig,
    PerformanceMetrics,
)

HIGHER_IS_BETTER = frozenset(
    {"accuracy", "precision", "recall", "f1", "roc_auc", "macro_f1", "weighted_f1", "r2"}
)
LOWER_IS_BETTER = frozenset({"mae", "rmse"})


class _Frozen(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")


class DegradationStatus(StrEnum):
    COMPARED = "compared"
    # The reference had no prediction and target, so there is no yardstick.
    NO_BASELINE = "no_baseline"
    # One side has no metrics, or they were computed under different rules.
    NOT_COMPARABLE = "not_comparable"


class MetricComparison(_Frozen):
    metric: str
    baseline: float | None
    current: float | None
    relative_change: float | None = Field(description="Positive = worse than the baseline")
    degraded: bool | None
    note: str | None = None


class Degradation(_Frozen):
    status: DegradationStatus
    reason: str | None = None
    tolerance: float
    degraded: bool | None = None
    metrics: list[MetricComparison] = Field(default_factory=list)


def compare_to_baseline(
    current: PerformanceMetrics,
    current_config: PerformanceConfig,
    baseline: PerformanceBaseline | None,
) -> Degradation:
    tolerance = current_config.degradation_tolerance

    def not_comparable(reason: str) -> Degradation:
        return Degradation(
            status=DegradationStatus.NOT_COMPARABLE, reason=reason, tolerance=tolerance
        )

    if baseline is None:
        return Degradation(
            status=DegradationStatus.NO_BASELINE,
            reason="the reference has no prediction and target, so no baseline was computed",
            tolerance=tolerance,
        )
    reference = baseline.metrics
    if reference.status is not MetricsStatus.EVALUATED:
        return not_comparable(f"the baseline has no metrics: {reference.reason}")
    if current.status is not MetricsStatus.EVALUATED:
        return not_comparable(f"the batch has no metrics: {current.reason}")
    if current.task_type is not reference.task_type:
        return not_comparable("the baseline was computed for a different task type")
    if current_config.probability_threshold != baseline.config.probability_threshold:
        return not_comparable(
            "the probability threshold differs from the baseline's "
            f"({current_config.probability_threshold} vs {baseline.config.probability_threshold})"
        )
    if current.positive_label != reference.positive_label:
        return not_comparable("the positive class differs from the baseline's")

    comparisons = [
        _compare(name, reference.metrics.get(name), value, tolerance)
        for name, value in current.metrics.items()
        if name in reference.metrics
    ]
    judged = [c.degraded for c in comparisons if c.degraded is not None]
    return Degradation(
        status=DegradationStatus.COMPARED,
        tolerance=tolerance,
        degraded=any(judged) if judged else None,
        metrics=comparisons,
    )


def _compare(
    name: str, baseline: float | None, current: float | None, tolerance: float
) -> MetricComparison:
    if baseline is None or current is None:
        return MetricComparison(
            metric=name,
            baseline=baseline,
            current=current,
            relative_change=None,
            degraded=None,
            note="undefined on one side",
        )
    if baseline == 0:
        return MetricComparison(
            metric=name,
            baseline=baseline,
            current=current,
            relative_change=None,
            degraded=None,
            note="a relative change from a baseline of 0 is undefined",
        )
    if name in LOWER_IS_BETTER:
        change = (current - baseline) / abs(baseline)
    else:
        change = (baseline - current) / abs(baseline)
    return MetricComparison(
        metric=name,
        baseline=baseline,
        current=current,
        relative_change=change,
        degraded=change > tolerance,
    )
