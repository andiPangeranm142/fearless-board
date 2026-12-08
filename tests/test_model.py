"""Tests for the pure-Python logistic regression, win-rate strength,
and metrics."""

import pytest

from pipeline.model import (LogisticModel, compute_winrate_strength,
                            evaluate, wilson_interval)


def test_wilson_interval_bounds():
    lo, hi = wilson_interval(5, 10)
    assert 0.0 <= lo < 0.5 < hi <= 1.0
    lo0, hi0 = wilson_interval(0, 0)
    assert (lo0, hi0) == (0.0, 1.0)
    lo1, hi1 = wilson_interval(10, 10)
    assert hi1 == 1.0 and lo1 > 0.5


def test_winrate_strength_first_games_are_zero_and_no_leakage():
    games = [
        {"game_id": "g1", "blue_team_id": "A", "red_team_id": "B",
         "blue_won": True},
        {"game_id": "g2", "blue_team_id": "A", "red_team_id": "B",
         "blue_won": True},
        {"game_id": "g3", "blue_team_id": "A", "red_team_id": "B",
         "blue_won": True},
        {"game_id": "g4", "blue_team_id": "A", "red_team_id": "B",
         "blue_won": False},
    ]
    diff = compute_winrate_strength(games)
    # Fewer than 3 prior games: strength is 0 (no history yet).
    assert diff["g1"] == 0.0
    assert diff["g2"] == 0.0
    assert diff["g3"] == 0.0
    # Before game 4, A has won 3/3 (strength +0.5) and B 0/3 (-0.5).
    assert diff["g4"] == pytest.approx(1.0)


def test_logistic_regression_beats_baseline_on_synthetic():
    # Feature 0 is a strong signal for label 1; feature 1 is noise.
    rows = []
    for i in range(200):
        x = {0: 1.0} if i % 2 == 0 else {1: 1.0}
        y = 1 if i % 2 == 0 else 0
        rows.append((x, y, {}))
    model = LogisticModel(n_features=2, l2=0.1, lr=0.5, epochs=300)
    model.fit([(x, y) for x, y, _ in rows])
    metrics = evaluate(model, rows)
    assert metrics["accuracy"] > 0.9
    assert metrics["log_loss"] < 0.4
    assert metrics["baseline_blue_win_rate"] == 0.5


def test_evaluate_calibration_deciles_sum_to_n():
    rows = [({0: 1.0}, i % 2, {}) for i in range(100)]
    model = LogisticModel(n_features=1, l2=1.0, lr=0.5, epochs=50)
    model.fit([(x, y) for x, y, _ in rows])
    metrics = evaluate(model, rows)
    total = sum(d["n"] for d in metrics["calibration_deciles"])
    assert total == 100
    for d in metrics["calibration_deciles"]:
        assert 0.0 <= d["mean_predicted"] <= 1.0
        assert 0.0 <= d["observed"] <= 1.0
        assert d["wilson_lo"] <= d["observed"] <= d["wilson_hi"]
