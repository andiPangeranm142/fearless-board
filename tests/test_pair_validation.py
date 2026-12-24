"""The pair-term held-out experiment must reproduce the shipped model
metrics from the aggregates alone, and pair terms must not beat it.
That negative result is why pair history carries no ranking points."""

import pytest

from pipeline.pair_validation import run


@pytest.fixture(scope="module")
def results():
    return run()


def test_split_matches_shipped_validation(results):
    assert results["n_train"] == 1253
    assert results["n_test"] == 442


def test_base_reproduces_published_held_out_metrics(results):
    base = results["results"][0]
    assert base["accuracy"] == pytest.approx(0.5973, abs=0.0005)
    assert base["log_loss"] == pytest.approx(0.6759, abs=0.0005)
    assert base["brier"] == pytest.approx(0.2404, abs=0.0005)


def test_no_pair_configuration_improves_held_out_log_loss(results):
    base = results["results"][0]
    for config in results["results"][1:]:
        assert config["log_loss"] > base["log_loss"], config["config"]


def test_pair_stats_pool_orientations_and_shrink():
    from pipeline.pair_validation import build_pair_stats, pair_term

    # Blue picks 0..4 beat red 5..9; then the same champions meet with
    # sides reversed and the 5..9 team wins again.
    rows = [
        ["g1", "15.1", 1, "b", "r", [0, 1, 2, 3, 4], [5, 6, 7, 8, 9], 1, 0.0],
        ["g2", "15.1", 1, "r", "b", [5, 6, 7, 8, 9], [0, 1, 2, 3, 4], 1, 0.0],
    ]
    together, versus = build_pair_stats(rows)
    assert together[(0, 1)] == [1, 2]
    # Pooled across orientations: champion 0 met champion 5 twice and
    # its team won once.
    assert versus[(0, 5)] == [1, 2]
    assert (5, 9) not in versus  # same team, never a cross-team pair
    # A pair at exactly 0.5 shrunk contributes zero deviation.
    assert pair_term(rows[0], together, versus, 20, "counter") == pytest.approx(0.0)
    # Unseen pairs contribute zero, never an exception.
    unseen = ["g3", "15.1", 1, "b", "r", [10, 11, 12, 13, 14],
              [15, 16, 17, 18, 19], 1, 0.0]
    assert pair_term(unseen, together, versus, 20, "both") == 0.0


def test_served_replay_also_rejects_pair_terms(results):
    served = results["served_base"]
    assert served["accuracy"] == pytest.approx(0.6380, abs=0.0005)
    assert served["log_loss"] == pytest.approx(0.6411, abs=0.0005)
    assert results["served_pair_configs_worse"] == results["served_pair_configs_total"] == 18
