"""Tests for quarantine handling, draft join by game_id, and the Fearless check."""

import json

import zstandard

from pipeline import aggregate as agg
from pipeline.build import _exit_code
from pipeline.extract import extract_series
from pipeline.quarantine import QUARANTINED_SERIES, is_quarantined


def _zst_bytes(batches) -> bytes:
    raw = b"\n".join(json.dumps(b).encode() for b in batches) + b"\n"
    return zstandard.ZstdCompressor().compress(raw)


def _draft_snapshot(game_id, seq, picks):
    """A seriesState snapshot carrying draftActions for one game."""
    actions = []
    for i, (kind, team, champ) in enumerate(picks, start=1):
        actions.append({
            "id": f"draft-action-{i}", "sequenceNumber": i, "type": kind,
            "drafter": {"id": team, "type": "team"},
            "draftable": {"id": f"champ-{champ}", "type": "character",
                          "name": champ},
        })
    return {"id": "batch-1", "seriesId": "999", "sequenceNumber": seq,
            "events": [{"id": "ev-1", "includesFullState": True,
                        "type": "series-started-game",
                        "seriesState": {
                            "games": [{"id": game_id, "sequenceNumber": 1,
                                       "started": True, "finished": False,
                                       "clock": {"currentSeconds": 0},
                                       "teams": [], "draftActions": actions}],
                        }}]}


def test_quarantine_list_has_18_series():
    assert len(QUARANTINED_SERIES) == 18
    assert is_quarantined("2885343")  # 2-feed file + phantom game
    assert is_quarantined("2782419")  # game 2 never started
    assert not is_quarantined("2754338")
    assert not is_quarantined("9999999")


def test_quarantined_games_excluded_from_game_table():
    games_csv = [
        {"game_id": "g1", "series_id": "2885343", "game_number": "1",
         "map": "Summoner's Rift", "patch": "16.2",
         "started_at": "2026-02-01T23:44:59Z", "finished": "True",
         "winner_team_id": "T1", "team1_id": "T1", "team1_side": "blue",
         "team2_id": "T2", "team2_side": "red"},
        {"game_id": "g2", "series_id": "2754338", "game_number": "1",
         "map": "Summoner's Rift", "patch": "15.1",
         "started_at": "2025-01-15T08:09:43Z", "finished": "True",
         "winner_team_id": "T1", "team1_id": "T1", "team1_side": "blue",
         "team2_id": "T2", "team2_side": "red"},
    ]
    rows, stats = agg.build_game_table(games_csv, {})
    assert stats["quarantined_games"] == 1
    assert stats["clean_games"] == 1
    assert rows[0]["quarantined"] is True
    assert rows[1]["clean"] is True


def test_draft_join_uses_game_id_not_game_number(tmp_path):
    """Series 2885343 pattern: two Game 1 entries (real + phantom).

    The phantom draft (1 ban) must never overwrite the real Game 1 draft;
    both live under their own game_id.
    """
    real_actions = [("ban", "T1", f"Ban{i}") for i in range(1, 7)]
    real_actions += [("pick", "T1", "Skarner"), ("pick", "T2", "Viktor"),
                     ("pick", "T2", "Corki"), ("pick", "T1", "K'Sante"),
                     ("pick", "T1", "Yone"), ("pick", "T2", "Sejuani")]
    real_actions += [("ban", "T2", "Ziggs"), ("ban", "T1", "Ambessa"),
                     ("ban", "T2", "Kai'Sa"), ("ban", "T1", "Jax")]
    real_actions += [("pick", "T2", "Leona"), ("pick", "T1", "Miss Fortune"),
                     ("pick", "T1", "Rell"), ("pick", "T2", "Jayce")]
    phantom_actions = [("ban", "T1", "K'Sante")]
    batches = [
        _draft_snapshot("real-game-id", 1, real_actions),
        _draft_snapshot("phantom-game-id", 2, phantom_actions),
    ]
    path = tmp_path / "events_2885343_grid.jsonl.zst"
    path.write_bytes(_zst_bytes(batches))
    rec = extract_series(str(path), "2885343")
    assert len(rec.games["real-game-id"].draft) == 20
    assert len(rec.games["phantom-game-id"].draft) == 1
    picks = [a.champion for a in rec.games["real-game-id"].draft
             if a.kind == "pick"]
    assert len(picks) == 10 and "Skarner" in picks
    assert "K'Sante" not in [a.champion for a in
                             rec.games["phantom-game-id"].draft
                             if a.kind == "pick"]


def test_remake_temp_game_id_is_ignored_by_join(tmp_path):
    """Series 2759883 pattern: 12 draft actions under a temporary game_id
    that never appears in games.csv. The join must not pick them up."""
    temp_actions = [("ban", "T1", f"Ban{i}") for i in range(1, 7)]
    temp_actions += [("pick", "T1", "Aatrox"), ("pick", "T2", "Ahri"),
                     ("pick", "T2", "Ashe"), ("pick", "T1", "Braum"),
                     ("pick", "T1", "Caitlyn"), ("pick", "T2", "Diana")]
    batches = [_draft_snapshot("temp-game-id", 1, temp_actions)]
    path = tmp_path / "events_2759883_grid.jsonl.zst"
    path.write_bytes(_zst_bytes(batches))
    rec = extract_series(str(path), "2759883")
    assert "temp-game-id" in rec.games
    # games.csv has no such game, so the game table never sees it.
    rows, _ = agg.build_game_table([], {"2759883": rec.games})
    assert rows == []


def test_two_feed_sessions_detected(tmp_path):
    batches = [
        {"id": "b1", "seriesId": "2885343", "sequenceNumber": 1,
         "events": [{"id": "e1", "type": "grid-started-feed",
                     "target": {"id": "feed-one", "type": "feed"}}]},
        {"id": "b2", "seriesId": "2885343", "sequenceNumber": 2,
         "events": [{"id": "e2", "type": "grid-started-feed",
                     "target": {"id": "feed-two", "type": "feed"}}]},
    ]
    path = tmp_path / "events_2885343_grid.jsonl.zst"
    path.write_bytes(_zst_bytes(batches))
    rec = extract_series(str(path), "2885343")
    assert rec.feed_ids == {"feed-one", "feed-two"}
    assert rec.has_feed_start is True


def test_fearless_check_flags_overlap():
    rows = [
        {"clean": True, "series_id": "S1", "game_number": 1,
         "blue_picks": ["A", "B", "C", "D", "E"],
         "red_picks": ["F", "G", "H", "I", "J"]},
        {"clean": True, "series_id": "S1", "game_number": 2,
         "blue_picks": ["A", "K", "L", "M", "N"],  # 'A' repeats: not Fearless
         "red_picks": ["O", "P", "Q", "R", "S"]},
    ]
    res = agg.check_fearless(rows)
    assert res["multi_game_series"] == 1
    assert res["game_pairs"] == 1
    assert res["overlap_pairs"] == 1


def test_fearless_check_passes_on_clean_data():
    rows = [
        {"clean": True, "series_id": "S1", "game_number": 1,
         "blue_picks": ["A", "B", "C", "D", "E"],
         "red_picks": ["F", "G", "H", "I", "J"]},
        {"clean": True, "series_id": "S1", "game_number": 2,
         "blue_picks": ["K", "L", "M", "N", "O"],
         "red_picks": ["P", "Q", "R", "S", "T"]},
    ]
    res = agg.check_fearless(rows)
    assert res["overlap_pairs"] == 0


def test_exit_code_zero_only_when_nothing_failed():
    assert _exit_code([], []) == 0
    assert _exit_code(["CHECK FAILED: x"], []) == 1
    # A failed series must fail the build even when every check passes.
    assert _exit_code([], ["123: InputIntegrityError: truncated"]) == 1
    assert _exit_code(["CHECK FAILED: x"], ["123: boom"]) == 1
