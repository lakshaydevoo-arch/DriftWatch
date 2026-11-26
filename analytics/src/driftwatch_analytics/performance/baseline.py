"""Performance baseline: the model's metrics on its own reference data (design §6).

When the reference dataset contains both the prediction and the target, the
model's performance on it is the yardstick later batches are compared with.
It is computed once, when the reference is profiled, and stored in the
profile together with the configuration used.
"""

import numpy as np
import pandas as pd
from pydantic import BaseModel, ConfigDict

from driftwatch_analytics.performance.metrics import (
    PerformanceConfig,
    PerformanceMetrics,
    compute_metrics,
)
from driftwatch_analytics.schema import ColumnRole, DatasetSchema
from driftwatch_analytics.schema.parsing import parse_column


class PerformanceBaseline(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    config: PerformanceConfig
    metrics: PerformanceMetrics


def reference_baseline(
    data: pd.DataFrame, schema: DatasetSchema, config: PerformanceConfig
) -> PerformanceBaseline | None:
    """Metrics of the reference's predictions against its labels, or ``None`` when the
    schema has no task type, prediction or target (nothing to compare with later)."""
    predictions = schema.with_role(ColumnRole.PREDICTION)
    targets = schema.with_role(ColumnRole.TARGET)
    if schema.task_type is None or not predictions or not targets:
        return None
    target = targets[0]
    parsed = parse_column(
        data[target.name], target.logical_type, integer_coded=target.integer_coded
    )
    valid = ~(parsed.missing | parsed.invalid)
    # Every reference row is its own label: the "join" is the rows with a valid label.
    joined = pd.DataFrame(
        {"row": np.flatnonzero(valid), "label": parsed.values[valid].reset_index(drop=True)}
    )
    return PerformanceBaseline(config=config, metrics=compute_metrics(data, joined, schema, config))
