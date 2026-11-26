"""Comparing a batch's metrics with the reference baseline (design §6)."""

import pytest

from driftwatch_analytics.performance import (
    Degradation,
    DegradationStatus,
    MetricComparison,
    MetricsStatus,
    PerformanceBaseline,
    PerformanceConfig,
    PerformanceMetrics,
    compare_to_baseline,
)
from driftwatch_analytics.schema import TaskType

DEFAULT = PerformanceConfig()


def _metrics(
    values: dict[str, float | None],
    task: TaskType = TaskType.BINARY_CLASSIFICATION,
    status: MetricsStatus = MetricsStatus.EVALUATED,
    positive: str | None = "true",
) -> PerformanceMetrics:
    return PerformanceMetrics(
        status=status,
        task_type=task,
        reason=None if status is MetricsStatus.EVALUATED else "too few rows",
        n_evaluated=100,
        n_missing_predictions=0,
        n_invalid_predictions=0,
        positive_label=positive,
        metrics=values,
    )


def _baseline(
    values: dict[str, float | None],
    config: PerformanceConfig = DEFAULT,
    task: TaskType = TaskType.BINARY_CLASSIFICATION,
    status: MetricsStatus = MetricsStatus.EVALUATED,
    positive: str | None = "true",
) -> PerformanceBaseline:
    return PerformanceBaseline(config=config, metrics=_metrics(values, task, status, positive))


def _by_metric(result: Degradation) -> dict[str, MetricComparison]:
    return {c.metric: c for c in result.metrics}


def test_a_drop_beyond_the_tolerance_is_degraded() -> None:
    result = compare_to_baseline(
        _metrics({"accuracy": 0.8, "f1": 0.78}), DEFAULT, _baseline({"accuracy": 0.9, "f1": 0.8})
    )

    assert result.status is DegradationStatus.COMPARED
    assert result.tolerance == 0.05
    comparisons = _by_metric(result)
    accuracy = comparisons["accuracy"]
    assert accuracy.relative_change == pytest.approx(0.1 / 0.9)
    assert accuracy.degraded is True
    f1 = comparisons["f1"]
    assert f1.relative_change == pytest.approx(0.025)
    assert f1.degraded is False
    assert result.degraded is True  # any metric


def test_lower_is_better_for_errors() -> None:
    result = compare_to_baseline(
        _metrics({"mae": 12.0, "rmse": 14.0}, task=TaskType.REGRESSION, positive=None),
        DEFAULT,
        _baseline({"mae": 10.0, "rmse": 16.0}, task=TaskType.REGRESSION, positive=None),
    )

    comparisons = _by_metric(result)
    assert comparisons["mae"].relative_change == pytest.approx(0.2)
    assert comparisons["mae"].degraded is True
    # RMSE improved: negative change, not degraded.
    assert comparisons["rmse"].relative_change == pytest.approx(-0.125)
    assert comparisons["rmse"].degraded is False


def test_exactly_the_tolerance_is_not_degraded() -> None:
    # 1/4 = 0.25 exactly in binary floating point.
    config = PerformanceConfig(degradation_tolerance=0.25)

    result = compare_to_baseline(
        _metrics({"mae": 5.0}, task=TaskType.REGRESSION, positive=None),
        config,
        _baseline({"mae": 4.0}, config, task=TaskType.REGRESSION, positive=None),
    )

    assert result.degraded is False


def test_the_tolerance_is_configurable() -> None:
    strict = PerformanceConfig(degradation_tolerance=0.01)

    result = compare_to_baseline(_metrics({"accuracy": 0.88}), strict, _baseline({"accuracy": 0.9}))

    assert result.tolerance == 0.01
    assert result.degraded is True


def test_a_negative_r2_baseline_is_compared_by_its_magnitude() -> None:
    result = compare_to_baseline(
        _metrics({"r2": -0.6}, task=TaskType.REGRESSION, positive=None),
        DEFAULT,
        _baseline({"r2": -0.5}, task=TaskType.REGRESSION, positive=None),
    )

    r2 = _by_metric(result)["r2"]
    assert r2.relative_change == pytest.approx(0.2)
    assert r2.degraded is True


def test_undefined_values_are_not_judged() -> None:
    result = compare_to_baseline(
        _metrics({"precision": None, "recall": 0.0}),
        DEFAULT,
        _baseline({"precision": 0.7, "recall": 0.0}),
    )

    comparisons = _by_metric(result)
    assert comparisons["precision"].degraded is None
    assert comparisons["recall"].degraded is None
    note = comparisons["recall"].note
    assert note is not None and "baseline of 0" in note
    assert result.degraded is None  # nothing could be judged


def test_only_metrics_present_on_both_sides_are_compared() -> None:
    result = compare_to_baseline(
        _metrics({"accuracy": 0.9, "roc_auc": 0.8}), DEFAULT, _baseline({"accuracy": 0.9})
    )

    assert list(_by_metric(result)) == ["accuracy"]


def test_without_a_baseline() -> None:
    result = compare_to_baseline(_metrics({"accuracy": 0.9}), DEFAULT, None)

    assert result.status is DegradationStatus.NO_BASELINE
    assert result.degraded is None


@pytest.mark.parametrize(
    ("current", "config", "baseline", "reason"),
    [
        (
            _metrics({}, status=MetricsStatus.INSUFFICIENT_DATA),
            DEFAULT,
            _baseline({"accuracy": 0.9}),
            "the batch has no metrics",
        ),
        (
            _metrics({"accuracy": 0.9}),
            DEFAULT,
            _baseline({}, status=MetricsStatus.UNAVAILABLE),
            "the baseline has no metrics",
        ),
        (
            _metrics({"accuracy": 0.9}, task=TaskType.MULTICLASS_CLASSIFICATION, positive=None),
            DEFAULT,
            _baseline({"accuracy": 0.9}),
            "different task type",
        ),
        (
            _metrics({"accuracy": 0.9}),
            PerformanceConfig(probability_threshold=0.7),
            _baseline({"accuracy": 0.9}),
            "probability threshold differs",
        ),
        (
            _metrics({"accuracy": 0.9}, positive="deny"),
            DEFAULT,
            _baseline({"accuracy": 0.9}, positive="approve"),
            "positive class differs",
        ),
    ],
)
def test_unlike_metrics_are_not_compared(
    current: PerformanceMetrics,
    config: PerformanceConfig,
    baseline: PerformanceBaseline,
    reason: str,
) -> None:
    result = compare_to_baseline(current, config, baseline)

    assert result.status is DegradationStatus.NOT_COMPARABLE
    assert result.reason is not None and reason in result.reason
    assert result.degraded is None
    assert result.metrics == []
