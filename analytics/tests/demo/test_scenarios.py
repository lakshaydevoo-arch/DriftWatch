import numpy as np
import pandas as pd
import pytest

from driftwatch_analytics.demo.scenarios import (
    CREDIT_BROKEN_WEEK,
    CREDIT_LABELLED_WEEKS,
    SCENARIOS,
    Scenario,
    credit_risk,
    delivery_time,
)


@pytest.fixture(scope="module", params=SCENARIOS, ids=lambda build: build.__name__)
def scenario(request: pytest.FixtureRequest) -> Scenario:
    built: Scenario = request.param()
    return built


def test_the_same_seed_gives_the_same_data() -> None:
    first, second = credit_risk(), credit_risk()

    pd.testing.assert_frame_equal(first.reference, second.reference)
    for a, b in zip(first.batches, second.batches, strict=True):
        pd.testing.assert_frame_equal(a.current, b.current)


def test_reference_has_every_configured_column(scenario: Scenario) -> None:
    columns = set(scenario.reference.columns)

    assert {
        scenario.record_id_column,
        scenario.prediction_column,
        scenario.target_column,
    } <= columns
    assert scenario.reference[scenario.record_id_column].is_unique
    assert scenario.reference[scenario.target_column].notna().all()


def test_batches_have_no_target_and_labels_match_their_batch(scenario: Scenario) -> None:
    for batch in scenario.batches:
        assert scenario.target_column not in batch.current.columns, batch.filename
        if batch.labels is None:
            continue
        assert list(batch.labels.columns) == [scenario.record_id_column, scenario.target_column]
        assert set(batch.labels[scenario.record_id_column]) == set(
            batch.current[scenario.record_id_column]
        )


def test_record_ids_are_unique_across_reference_and_batches(scenario: Scenario) -> None:
    ids = pd.concat(
        [scenario.reference[scenario.record_id_column]]
        + [batch.current[scenario.record_id_column] for batch in scenario.batches]
    )

    assert ids.is_unique


def test_model_request_names_the_columns(scenario: Scenario) -> None:
    assert scenario.model_request() == {
        "name": scenario.name,
        "taskType": scenario.task_type,
        "recordIdColumn": scenario.record_id_column,
        "predictionColumn": scenario.prediction_column,
        "targetColumn": scenario.target_column,
    }


def test_credit_risk_is_stable_first_then_drifts() -> None:
    scenario = credit_risk()
    reference = scenario.reference

    for batch in scenario.batches[:4]:
        assert abs(batch.current["age"].mean() - reference["age"].mean()) < 1.5
        assert abs(batch.current["credit_score"].mean() - reference["credit_score"].mean()) < 6
    last = scenario.batches[-1].current
    assert reference["age"].mean() - last["age"].mean() == pytest.approx(12, abs=1.5)
    assert reference["credit_score"].mean() - last["credit_score"].mean() == pytest.approx(
        48, abs=6
    )
    assert (last["employment"] == "self_employed").mean() > 0.3


def test_credit_risk_has_a_broken_week_and_late_labels() -> None:
    batches = credit_risk().batches
    broken = batches[CREDIT_BROKEN_WEEK - 1]

    assert "default_probability" not in broken.current.columns
    assert broken.labels is None
    assert all(batch.labels is None for batch in batches[CREDIT_LABELLED_WEEKS:])
    assert all(
        batch.labels is not None
        for week, batch in enumerate(batches[:CREDIT_LABELLED_WEEKS], start=1)
        if week != CREDIT_BROKEN_WEEK
    )


def test_credit_risk_misses_incomes_in_week_11_only() -> None:
    batches = credit_risk().batches

    assert batches[10].current["income"].isna().mean() == pytest.approx(0.08)
    assert all(batch.current["income"].notna().all() for i, batch in enumerate(batches) if i != 10)


def test_credit_risk_model_is_wrong_about_self_employed_after_week_8() -> None:
    """After week 8 the self-employed default more often than predicted."""
    scenario = credit_risk()

    def gap(week: int) -> float:
        batch = scenario.batches[week - 1]
        assert batch.labels is not None
        joined = batch.current.merge(batch.labels, on="application_id")
        self_employed = joined[joined["employment"] == "self_employed"]
        return float(
            self_employed["defaulted"].mean() - self_employed["default_probability"].mean()
        )

    assert abs(gap(2)) < 0.05
    assert gap(10) > 0.1


def test_delivery_time_gets_an_airport_zone_and_slower_deliveries() -> None:
    scenario = delivery_time()

    for week, batch in enumerate(scenario.batches, start=1):
        has_airport = bool((batch.current["zone"] == "airport").any())
        assert has_airport == (week >= 5), batch.filename
    for week in (1, 8):
        batch = scenario.batches[week - 1]
        assert batch.labels is not None
        joined = batch.current.merge(batch.labels, on="order_id")
        error = np.mean(joined["delivery_minutes"] - joined["predicted_minutes"])
        if week == 1:
            assert abs(error) < 1
        else:
            assert error > 3
