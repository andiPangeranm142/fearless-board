"""Regression tests for the temporal evaluation and replay labels."""

import pytest

from pipeline.model import validate_evaluation_split


SPLIT = "2026-01-01T00:00:00Z"
SERVED = {"note": "Retrospective replay with full-season team strength: "
                  "the same test games are scored with end-of-data win rates."}


def row(game_id, started_at):
    return {"game_id": game_id, "started_at": started_at}


def test_valid_time_split_and_replay_label():
    train = [row("train", "2025-12-31T23:59:59Z")]
    test = [row("test", SPLIT)]
    assert validate_evaluation_split(train, test, SPLIT, SERVED) is None


@pytest.mark.parametrize("started_at", [SPLIT, "2026-02-01T00:00:00Z"])
def test_rejects_train_rows_at_or_after_split(started_at):
    with pytest.raises(ValueError, match="train"):
        validate_evaluation_split([row("train", started_at)], [], SPLIT, SERVED)


def test_rejects_test_rows_before_split():
    with pytest.raises(ValueError, match="test"):
        validate_evaluation_split([], [row("test", "2025-12-31T23:59:59Z")],
                                  SPLIT, SERVED)


def test_rejects_game_id_overlap():
    train = [row("same", "2025-01-01T00:00:00Z")]
    test = [row("same", "2026-01-01T00:00:00Z")]
    with pytest.raises(ValueError, match="overlap"):
        validate_evaluation_split(train, test, SPLIT, SERVED)


@pytest.mark.parametrize("note", [
    "Prospective replay with full-season team strength",
    "Retrospective replay with pre-game team strength",
    "Retrospective replay with full-season team strength: prospective accuracy",
    "",
])
def test_rejects_mislabeled_served_replay(note):
    with pytest.raises(ValueError, match="served"):
        validate_evaluation_split([], [], SPLIT, {"note": note})


def test_rejects_missing_served_replay_label():
    with pytest.raises(ValueError, match="served"):
        validate_evaluation_split([], [], SPLIT, {})


@pytest.mark.parametrize("bad_row", [
    row("train", ""),
    row("train", "2025-01-01T00:00:00"),
    row("", "2025-01-01T00:00:00Z"),
])
def test_rejects_unverifiable_rows(bad_row):
    with pytest.raises(ValueError):
        validate_evaluation_split([bad_row], [], SPLIT, SERVED)


def test_compares_real_instants_not_timestamp_strings():
    train = [row("train", "2026-01-01T00:30:00+01:00")]
    test = [row("test", "2025-12-31T23:30:00-01:00")]
    validate_evaluation_split(train, test, SPLIT, SERVED)