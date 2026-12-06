"""The demo's models and their weekly data, with the drift each week contains.

Pure data: no I/O. Each scenario is a model definition, a reference dataset
with predictions and targets, and a list of weekly batches. What changes in
each week is written in its ``story``, so the dashboard's findings can be
checked against what was put in.
"""

from collections.abc import Callable
from dataclasses import dataclass

import numpy as np
import pandas as pd

from driftwatch_analytics.synthetic import (
    LOAN_APPLICANT_FEATURES,
    CategoricalFeature,
    LogNormalFeature,
    NormalFeature,
    generate_dataset,
    inject_missing,
    resample_categories,
    shift_mean,
)


@dataclass(frozen=True)
class Batch:
    """One week of production data."""

    filename: str
    story: str
    current: pd.DataFrame
    # Ground truth for the batch (record id + target), or None while it has
    # not arrived yet.
    labels: pd.DataFrame | None


@dataclass(frozen=True)
class Scenario:
    name: str
    task_type: str
    record_id_column: str
    prediction_column: str
    target_column: str
    reference: pd.DataFrame
    batches: tuple[Batch, ...]

    def model_request(self) -> dict[str, str]:
        """The body of ``POST /api/v1/models``."""
        return {
            "name": self.name,
            "taskType": self.task_type,
            "recordIdColumn": self.record_id_column,
            "predictionColumn": self.prediction_column,
            "targetColumn": self.target_column,
        }


def _sigmoid(x: np.ndarray) -> np.ndarray:
    result: np.ndarray = 1.0 / (1.0 + np.exp(-x))
    return result


# --- Credit risk: binary classification ---------------------------------------

CREDIT_WEEKS = 12
CREDIT_REFERENCE_ROWS = 5000
CREDIT_BATCH_ROWS = 2000
# The week whose export loses the prediction column (a failed run).
CREDIT_BROKEN_WEEK = 7
# Labels arrive late: the last weeks have none yet.
CREDIT_LABELLED_WEEKS = 10


def _credit_logit(df: pd.DataFrame, *, self_employed_risk: float) -> np.ndarray:
    """Log-odds of default. ``self_employed_risk`` lets the real world change."""
    credit = (650.0 - df["credit_score"].to_numpy(dtype=float)) / 70.0
    youth = (40.0 - df["age"].to_numpy(dtype=float)) / 12.0
    income = df["income"].to_numpy(dtype=float)
    # Missing incomes count as average.
    low_income = np.nan_to_num((10.5 - np.log(income)) / 0.5, nan=0.0)
    employment = df["employment"]
    logit: np.ndarray = (
        -1.4
        + 1.0 * credit
        + 0.3 * youth
        + 0.5 * low_income
        + 1.2 * (employment == "unemployed").to_numpy(dtype=float)
        + self_employed_risk * (employment == "self_employed").to_numpy(dtype=float)
    )
    return logit


def _credit_scored(
    features: pd.DataFrame, prefix: str, rng: np.random.Generator, *, self_employed_risk: float
) -> pd.DataFrame:
    """Adds ids, the model's prediction and the true outcome to features."""
    df = features.copy()
    df["age"] = df["age"].round(1)
    df["income"] = df["income"].round(2)
    df["credit_score"] = df["credit_score"].round(0)
    df.insert(0, "application_id", [f"{prefix}-{i:05d}" for i in range(len(df))])
    # The model learned the reference world, where self-employment adds no risk.
    df["default_probability"] = np.round(_sigmoid(_credit_logit(df, self_employed_risk=0.0)), 4)
    truth = _sigmoid(_credit_logit(df, self_employed_risk=self_employed_risk))
    df["defaulted"] = (rng.random(len(df)) < truth).astype(int)
    return df


def credit_risk(seed: int = 20261206) -> Scenario:
    """A loan default model whose applicants and world change over 12 weeks."""
    rng = np.random.default_rng(seed)
    reference = _credit_scored(
        generate_dataset(LOAN_APPLICANT_FEATURES, CREDIT_REFERENCE_ROWS, rng),
        "ref",
        rng,
        self_employed_risk=0.0,
    )

    batches: list[Batch] = []
    for week in range(1, CREDIT_WEEKS + 1):
        features = generate_dataset(LOAN_APPLICANT_FEATURES, CREDIT_BATCH_ROWS, rng)
        story = ["Stable: the same population as the reference."]
        self_employed_risk = 0.0
        if week >= 5:
            # A new marketing channel brings in younger applicants with lower scores.
            steps = week - 4
            features = shift_mean(features, "age", -1.5 * steps)
            features = shift_mean(features, "credit_score", -6.0 * steps)
            story = [
                f"Applicants {1.5 * steps:.1f} years younger, credit scores {6 * steps} lower."
            ]
        if week >= 9:
            features = resample_categories(
                features,
                "employment",
                ("salaried", "self_employed", "unemployed"),
                (0.50, 0.35, 0.15),
                rng,
            )
            # The economy turns: self-employed borrowers now default more often,
            # which the model never saw.
            self_employed_risk = 1.0
            story.append("More self-employed applicants, who now default more often.")
        if week == 11:
            features = inject_missing(features, "income", 0.08, rng)
            story.append("8% of incomes missing (an upstream form change).")
        current = _credit_scored(
            features, f"w{week:02d}", rng, self_employed_risk=self_employed_risk
        )
        labels = current[["application_id", "defaulted"]] if week <= CREDIT_LABELLED_WEEKS else None
        current = current.drop(columns=["defaulted"])
        if week == CREDIT_BROKEN_WEEK:
            current = current.drop(columns=["default_probability"])
            labels = None
            story = ["The export lost the prediction column: the run fails."]
        if week > CREDIT_LABELLED_WEEKS:
            story.append("Labels not in yet.")
        batches.append(Batch(f"applications-week-{week:02d}.csv", " ".join(story), current, labels))

    return Scenario(
        name="credit-risk",
        task_type="BINARY_CLASSIFICATION",
        record_id_column="application_id",
        prediction_column="default_probability",
        target_column="defaulted",
        reference=reference,
        batches=tuple(batches),
    )


# --- Delivery time: regression ------------------------------------------------

DELIVERY_WEEKS = 8
DELIVERY_REFERENCE_ROWS = 4000
DELIVERY_BATCH_ROWS = 1500

DELIVERY_FEATURES = (
    LogNormalFeature("distance_km", mean_log=1.2, sigma=0.5),
    NormalFeature("items", mean=4.0, std=1.5),
    NormalFeature("order_hour", mean=15.0, std=3.5),
    CategoricalFeature(
        "zone", categories=("centre", "north", "south", "east"), probabilities=(0.4, 0.2, 0.2, 0.2)
    ),
)


def _delivery_minutes(df: pd.DataFrame, *, traffic: float) -> np.ndarray:
    distance = df["distance_km"].to_numpy(dtype=float)
    items = np.clip(df["items"].to_numpy(dtype=float), 1.0, None)
    minutes: np.ndarray = 12.0 + 3.2 * distance * traffic + 0.8 * items
    return minutes


def _delivery_scored(
    features: pd.DataFrame, prefix: str, rng: np.random.Generator, *, traffic: float
) -> pd.DataFrame:
    df = features.copy()
    df["distance_km"] = df["distance_km"].round(2)
    df["items"] = np.clip(np.round(df["items"]), 1, None).astype(int)
    df["order_hour"] = np.clip(np.round(df["order_hour"]), 0, 23).astype(int)
    df.insert(0, "order_id", [f"{prefix}-{i:05d}" for i in range(len(df))])
    # The model learned normal traffic.
    df["predicted_minutes"] = np.round(_delivery_minutes(df, traffic=1.0), 1)
    actual = _delivery_minutes(df, traffic=traffic) + rng.normal(0.0, 3.0, len(df))
    df["delivery_minutes"] = np.round(actual, 1)
    return df


def delivery_time(seed: int = 20261207) -> Scenario:
    """A delivery-time model that meets a new zone and heavier traffic."""
    rng = np.random.default_rng(seed)
    reference = _delivery_scored(
        generate_dataset(DELIVERY_FEATURES, DELIVERY_REFERENCE_ROWS, rng), "ref", rng, traffic=1.0
    )
    batches: list[Batch] = []
    for week in range(1, DELIVERY_WEEKS + 1):
        features = generate_dataset(DELIVERY_FEATURES, DELIVERY_BATCH_ROWS, rng)
        traffic = 1.0
        story = "Stable."
        if week >= 5:
            # Service starts at the airport: a new zone with long trips, and
            # road works slow every trip down.
            features = resample_categories(
                features,
                "zone",
                ("centre", "north", "south", "east", "airport"),
                (0.3, 0.15, 0.15, 0.15, 0.25),
                rng,
            )
            airport = (features["zone"] == "airport").to_numpy()
            features.loc[airport, "distance_km"] = features.loc[airport, "distance_km"] * 2.5
            traffic = 1.35
            story = "New airport zone with long trips; road works slow every delivery."
        current = _delivery_scored(features, f"w{week:02d}", rng, traffic=traffic)
        labels = current[["order_id", "delivery_minutes"]]
        batches.append(
            Batch(
                f"orders-week-{week:02d}.csv",
                story,
                current.drop(columns=["delivery_minutes"]),
                labels,
            )
        )
    return Scenario(
        name="delivery-time",
        task_type="REGRESSION",
        record_id_column="order_id",
        prediction_column="predicted_minutes",
        target_column="delivery_minutes",
        reference=reference,
        batches=tuple(batches),
    )


SCENARIOS: tuple[Callable[[], Scenario], ...] = (credit_risk, delivery_time)
