"""Tests for aggregate builders: missing bans, sparse cells, role coverage."""

from pipeline import aggregate as agg
from pipeline.roles import CHAMPION_ROLE, role_of


def _row(game_id="g1", series_id="S1", gn=1, blue_picks=None, red_picks=None,
         blue_bans=None, red_bans=None, blue_won=True, patch="15.1",
         clean=True, started_at="2025-01-15T08:09:43Z"):
    return {
        "game_id": game_id, "series_id": series_id, "game_number": gn,
        "patch": patch, "started_at": started_at,
        "finished": True, "quarantined": False, "clean": clean,
        "blue_team_id": "T1", "red_team_id": "T2", "blue_won": blue_won,
        "winner_team_id": "T1" if blue_won else "T2",
        "blue_picks": blue_picks or ["A", "B", "C", "D", "E"],
        "red_picks": red_picks or ["F", "G", "H", "I", "J"],
        "blue_bans": blue_bans or ["K", "L", "M", "N", "O"],
        "red_bans": red_bans or ["P", "Q", "R", "S", "T"],
        "draft_pattern": "BBBBBBPPPPPPBBBBPPPP",
        "n_picks": 10, "n_bans": len(blue_bans or []) + len(red_bans or []),
        "objectives": [], "jungle_waypoints": {}, "roster_players": {},
    }


def test_missing_bans_counted_not_zero_filled():
    """A game with 8 bans keeps n_bans == 8: missing bans are unknown,
    never back-filled with zeros."""
    from pipeline.extract import DraftAction, GameExtract
    actions = [DraftAction(seq=i, kind="ban", team_id="T1", champion=f"B{i}")
               for i in range(1, 5)]
    actions += [DraftAction(seq=i, kind="ban", team_id="T2", champion=f"R{i}")
                for i in range(5, 9)]
    actions += [DraftAction(seq=9 + i, kind="pick", team_id="T1",
                            champion=c)
                for i, c in enumerate(["A", "B", "C", "D", "E"])]
    actions += [DraftAction(seq=14 + i, kind="pick", team_id="T2",
                            champion=c)
                for i, c in enumerate(["F", "G", "H", "I", "J"])]
    ext = GameExtract(game_id="g1", draft=actions)
    rows, stats = agg.build_game_table(
        [{"game_id": "g1", "series_id": "S1", "game_number": "1",
          "map": "Summoner's Rift", "patch": "15.1",
          "started_at": "2025-01-15T08:09:43Z", "finished": "True",
          "winner_team_id": "T1", "team1_id": "T1", "team1_side": "blue",
          "team2_id": "T2", "team2_side": "red"}],
        {"S1": {"g1": ext}})
    assert stats["clean_games"] == 1
    assert stats["clean_missing_bans"] == 1
    assert rows[0]["n_bans"] == 8
    assert rows[0]["n_picks"] == 10
    assert rows[0]["blue_bans"] == ["B1", "B2", "B3", "B4"]


def test_meta_counts_clean_only():
    """Junie pipeline review #11: player games, tournament games and
    the blue-side baseline must count clean games only. A quarantined
    game must not inflate any of them."""
    clean_row = _row()
    q_row = _row(game_id="gQ", series_id="SQ", gn=1, clean=False)
    rows = [clean_row, q_row]
    rosters = [
        {"title": "lol", "participation_status": "active", "game_id": "g1",
         "team_id": "T1", "player_id": "p1", "player_name": "Faker",
         "character_name": "A"},
        {"title": "lol", "participation_status": "active", "game_id": "gQ",
         "team_id": "T1", "player_id": "p1", "player_name": "Faker",
         "character_name": "A"},
    ]
    fearless = {"multi_game_series": 0, "game_pairs": 0, "overlap_pairs": 0}
    series_rows = [{"series_id": "S1", "event": "LCK Split 2 2025"},
                   {"series_id": "SQ", "event": "LCK Split 2 2025"}]
    meta = agg.build_meta(
        rows,
        [{"title": "lol", "team_id": "T1", "name": "T1"},
         {"title": "lol", "team_id": "T2", "name": "T2"}],
        [{"title": "lol", "player_id": "p1", "name": "Faker",
          "latest_team_id": "T1"}],
        [], [], rosters, fearless, fearless, series_rows)
    assert meta["games_clean"] == 1
    assert meta["games_finished"] == 2  # descriptive all-finished total
    assert meta["blue_side_wins"] == 1
    assert meta["baseline_blue_winrate"] == 1.0  # 1/1 clean, not 2/2
    assert meta["players"] == [{"id": "p1", "name": "Faker",
                                "team_id": "T1", "games": 1}]
    assert meta["tournaments"] == [{"name": "LCK Split 2 2025",
                                    "series": 2, "games": 1}]


def test_fearless_roster_check_uses_clean_games_only():
    """Junie pipeline review #11: the roster-source Fearless check must
    not count multi-game series whose games are all quarantined."""
    rosters = []
    for sid, gid_prefix in (("S1", "g"), ("SQ", "q")):
        for gn, champ in ((1, "A"), (2, "B")):
            rosters.append({
                "title": "lol", "participation_status": "active",
                "series_id": sid, "game_id": f"{gid_prefix}{gn}",
                "game_number": str(gn), "team_id": "T1",
                "player_id": "p1", "player_name": "Faker",
                "character_name": champ})
    out = agg.check_fearless_rosters(rosters, clean_game_ids={"g1", "g2"})
    assert out["multi_game_series"] == 1
    assert out["game_pairs"] == 1
    assert out["overlap_pairs"] == 0
    # Without the clean filter the quarantined series counts too.
    out_all = agg.check_fearless_rosters(rosters)
    assert out_all["multi_game_series"] == 2


def test_draft_dna_complete_ban_denominator():
    """Junie pipeline review #12: ban_games counts only games where
    the team had 5 bans; a 4-ban game must not enter the denominator."""
    rows = [_row(),
            _row(game_id="g2", gn=2, blue_won=False,
                 blue_bans=["K", "L", "M", "N"])]
    champ_uuid = {c: f"uuid-{c}" for c in sorted(
        {*rows[0]["blue_picks"], *rows[0]["red_picks"],
         *rows[0]["blue_bans"], *rows[0]["red_bans"]})}
    out = agg.build_draft_dna(rows, [], champ_uuid)
    t1 = out["teams"]["T1"]  # blue in both games; game 2 has 4 bans
    assert t1["games"] == 2
    assert t1["ban_games"]["all"] == 1
    assert t1["ban_games"]["by_game_side"] == {"1|blue": 1}
    t2 = out["teams"]["T2"]  # red in both games; 5 bans each time
    assert t2["ban_games"]["all"] == 2
    assert t2["ban_games"]["by_game_side"] == {"1|red": 1, "2|red": 1}


def test_pickban_rates_exposure_denominators():
    """Junie pipeline review #12/#13: each rate cell carries the real
    exposure (games in scope) and complete-ban games; ``games`` stays
    the occurrence count (picks + bans of that champion)."""
    rows = [_row(),
            _row(game_id="g2", gn=2, blue_won=False,
                 blue_bans=["K", "L", "M", "N"])]
    champ_uuid = {c: f"uuid-{c}" for c in sorted(
        {*rows[0]["blue_picks"], *rows[0]["red_picks"],
         *rows[0]["blue_bans"], *rows[0]["red_bans"]})}
    out = agg.build_pickban_rates(rows, champ_uuid)
    g1 = [c for c in out["rates"]
          if c["champion"] == "uuid-K" and c["game"] == 1
          and c["side"] == "blue"][0]
    assert g1["ban_n"] == 1 and g1["games"] == 1  # occurrence count
    assert g1["exposure_games"] == 1
    assert g1["complete_ban_games"] == 1
    g2 = [c for c in out["rates"]
          if c["champion"] == "uuid-K" and c["game"] == 2
          and c["side"] == "blue"][0]
    assert g2["exposure_games"] == 1
    assert g2["complete_ban_games"] == 0  # blue had only 4 bans in g2
    assert out["patch_trend"][0]["exposure_games"] == 2


def test_pickban_rates_only_nonzero_cells():
    rows = [_row(), _row(game_id="g2", gn=2, blue_won=False)]
    champ_uuid = {c: f"uuid-{c}" for c in sorted(
        {*rows[0]["blue_picks"], *rows[0]["red_picks"],
         *rows[0]["blue_bans"], *rows[0]["red_bans"]})}
    out = agg.build_pickban_rates(rows, champ_uuid)
    assert out["rates"]  # some cells
    for cell in out["rates"]:
        # Object rows: pick_n + ban_n > 0 (no empty cells), games > 0.
        assert cell["pick_n"] + cell["ban_n"] > 0
        assert cell["games"] > 0
        assert cell["champion"].startswith("uuid-")
        assert cell["side"] in ("blue", "red")
    for cell in out["patch_trend"]:
        assert cell["pick_n"] + cell["ban_n"] > 0


def test_draft_dna_object_rows_and_comfort():
    rows = [_row(), _row(game_id="g2", gn=2, blue_won=False)]
    champ_uuid = {c: f"uuid-{c}" for c in sorted(
        {*rows[0]["blue_picks"], *rows[0]["red_picks"],
         *rows[0]["blue_bans"], *rows[0]["red_bans"]})}
    rosters = [
        {"title": "lol", "participation_status": "active", "game_id": "g1",
         "team_id": "T1", "player_id": "p1", "player_name": "Faker",
         "character_name": "A"},
        {"title": "lol", "participation_status": "active", "game_id": "g1",
         "team_id": "T1", "player_id": "p1", "player_name": "Faker",
         "character_name": "A"},
    ]
    out = agg.build_draft_dna(rows, rosters, champ_uuid)
    t1 = out["teams"]["T1"]
    assert t1["games"] == 2
    assert t1["tendencies"]["games"] == 2
    assert t1["tendencies"]["first_pick_rate"] == 1.0  # T1 is blue twice
    assert t1["tendencies"]["counter_pick_rate"] == 0.0
    pick = t1["picks"][0]
    assert set(pick) == {"champion", "game", "side", "n", "wins"}
    assert pick["champion"].startswith("uuid-")
    assert pick["side"] in ("blue", "red")
    # Comfort: Faker played A twice for T1 in game g1, which T1 won.
    comfort = t1["comfort"]
    assert comfort and comfort[0]["player"] == "Faker"
    assert comfort[0]["champion"] == "uuid-A"
    assert comfort[0]["n"] == 2
    assert comfort[0]["win_rate"] == 1.0


def test_jungle_routes_archetype_shape():
    waypoints = {b: (200, 800) for b in range(0, 30, 5)}
    row = _row()
    row["roster_players"] = {
        "T1": {"p1": ("HamBak", "Skarner"), "p3": ("Jiwoo", "Ezreal")},
        "T2": {"q1": ("Sponge", "Sejuani"), "q3": ("Aiming", "Kai'Sa")},
    }
    row["jungle_waypoints"] = {"T1": {"p1": dict(waypoints)},
                               "T2": {"q1": dict(waypoints)}}
    row2 = _row(game_id="g2", gn=2)
    row2["roster_players"] = row["roster_players"]
    row2["jungle_waypoints"] = row["jungle_waypoints"]
    out = agg.build_jungle_routes([row, row2], [
        {"title": "lol", "team_id": "T1", "name": "T1"},
        {"title": "lol", "team_id": "T2", "name": "T2"},
    ])
    assert "archetypes" in out and "teams" not in out
    arch = out["archetypes"]["T1"]
    assert arch and arch[0]["name"] == "Blue, top start"
    assert arch[0]["side"] == "blue"
    assert arch[0]["games"] == 2
    assert arch[0]["waypoints"]  # per-10 s medians across the 2 routes
    assert out["traces"] == out["c9_traces"] == []


def test_objectives_flat_fields():
    row = _row()
    row["objectives"] = [(420, "T1", "dragon"), (500, "T2", "dragon"),
                         (600, "T1", "herald")]
    out = agg.build_objectives([row], [
        {"title": "lol", "team_id": "T1", "name": "T1"},
        {"title": "lol", "team_id": "T2", "name": "T2"},
    ])
    cell = out["teams"]["T1"]["by_game"]["1"]
    assert cell["first_drake_median_s"] == 420.0
    assert cell["first_herald_median_s"] == 600.0
    assert cell["drake_secure_rate"] == 1.0  # T1 took the first drake
    assert cell["drake_secure_n"] == 1
    assert cell["games"] == 1
    assert "c9_timeline" in out and "c9_timelines" not in out


def test_how_to_win_flat_cards():
    # 10 series, each with Game 1 + Game 2. T1 picks B in 5 Game 1s
    # (denied there) and not in the other 5 (available). T1 wins Game 2
    # exactly when B was denied.
    rows = []
    for i in range(10):
        denied = i < 5
        g1_blue = ["A", "B", "C", "D", "E"] if denied else ["A", "F", "G", "H", "I"]
        rows.append(_row(game_id=f"s{i}g1", series_id=f"S{i}", gn=1,
                         blue_picks=g1_blue, blue_won=True))
        rows.append(_row(game_id=f"s{i}g2", series_id=f"S{i}", gn=2,
                         blue_picks=["O", "P", "Q", "R", "S"],
                         blue_won=denied))
    out = agg.build_how_to_win(rows, {"T1": "T1", "T2": "T2"})
    assert "cards" in out and "opponents" not in out
    deny = [c for c in out["cards"] if c["type"] == "deny"
            and c["champion"] == "B"]
    assert deny, "expected a deny card for B"
    card = deny[0]
    assert card["opponent_team_id"] == "T1"
    assert card["game"] == 2
    assert card["n"] == 10
    assert card["rate"] == 1.0
    assert card["delta_winrate"] == 1.0
    # Opponent won every denied game and no open game, so the card
    # must not recommend denying the champion.
    assert card["title"] == "Do not deny B in Game 1"
    assert set(card["interval"]) and len(card["interval"]) == 2
    assert card["evidence"]["n_denied"] == 5
    assert card["evidence"]["n_available"] == 5
    gn_card = [c for c in out["cards"] if c["type"] == "game_number"]
    assert gn_card and gn_card[0]["game"] == 2


def test_meta_team_tags():
    assert agg.team_tag("Cloud9 Kia") == "C9"
    assert agg.team_tag("100 Thieves") == "100T"
    assert agg.team_tag("TBD-1") == "TBD"


def test_champion_missing_from_characters_csv_gets_fallback_uuid():
    """Graves is picked/banned in clean games but has no row in
    characters.csv (155 names vs 156 draft champions). The build must
    not crash; the fallback uuid must match between meta.json and the
    draft aggregates so the demo resolves the name."""
    assert agg.champion_uuid("Graves", {}) == "missing-graves"
    assert agg.champion_uuid("Ahri", {"Ahri": "uuid-ahri"}) == "uuid-ahri"
    rows = [_row(blue_picks=["Graves", "B", "C", "D", "E"])]
    out = agg.build_pickban_rates(rows, {})
    graves = [c for c in out["rates"] if c["champion"] == "missing-graves"]
    assert graves and graves[0]["pick_n"] == 1


def test_model_json_matches_browser_formula():
    """The serialized model.json must reproduce the trained model's
    predictions through the exact formula in docs/js/fearless.js:
    logit = blue_side + sum(contrib[blue]) - sum(contrib[red])
          + team_strength * strength_diff."""
    import math
    champs = ["A", "B", "C", "D", "E", "F", "G", "H", "I", "J"]
    champ_index = {c: i for i, c in enumerate(champs)}
    champ_uuid = {c: f"uuid-{c}" for c in champs}
    rows = []
    for i in range(40):
        # Blue wins when it picks A (strong signal), loses otherwise.
        blue_won = i % 2 == 0
        blue = ["A", "B", "C", "D", "E"] if blue_won else ["F", "G", "H", "I", "J"]
        red = ["F", "G", "H", "I", "J"] if blue_won else ["A", "B", "C", "D", "E"]
        rows.append(_row(game_id=f"g{i}", series_id=f"S{i}", gn=1,
                         blue_picks=blue, red_picks=red,
                         blue_won=blue_won,
                         started_at=("2025-06-01T00:00:00Z" if i < 20
                                     else "2026-06-01T00:00:00Z")))
    model_json, model_rows, stats = agg.build_model(rows, champ_index,
                                                     champ_uuid)
    assert model_json["intercept"] == 0
    assert set(model_json) >= {"blue_side", "champion_contrib",
                               "team_strength", "validation"}
    # Served validation (Junie pipeline review #4/#5): the exact served
    # formula (full-season team strengths) replayed on the test set,
    # with the probability shift vs trained features.
    served = model_json["validation"]["served"]
    assert served["n_test"] == 20
    assert served["note"].startswith(
        "Retrospective replay with full-season team strength:")
    assert 0.0 <= served["accuracy"] <= 1.0
    assert 0.0 <= served["mean_abs_prob_shift_vs_trained"] <= 1.0
    assert 0 <= served["rows_shifted_over_5pts"] <= 20
    assert 0.0 <= served["max_prob_shift"] <= 1.0
    # Regression (Dec 2026): champion_contrib must be keyed by champion
    # id, the key space the browser draft steps carry. Name keys silently
    # zero every contribution in docs/js/fearless.js (contrib[uuid]
    # misses), so the live win rate never moved with the draft.
    assert set(model_json["champion_contrib"]) == set(champ_uuid.values())
    assert model_json["validation"]["n_train"] == 20
    assert model_json["validation"]["n_test"] == 20
    assert "interval_95" in model_json["validation"]
    assert set(model_rows) >= {"columns", "champions", "rows"}
    strength = {r[0]: r[8] for r in model_rows["rows"]}
    contrib = model_json["champion_contrib"]
    correct = 0
    n_test = 0
    for r in rows:
        if r["started_at"] < "2026-01-01":
            continue
        n_test += 1
        logit = (model_json["blue_side"]
                 + sum(contrib[champ_uuid[c]] for c in r["blue_picks"])
                 - sum(contrib[champ_uuid[c]] for c in r["red_picks"])
                 + model_json["team_strength"] * strength[r["game_id"]])
        p = 1.0 / (1.0 + math.exp(-logit))
        if (p >= 0.5) == r["blue_won"]:
            correct += 1
    assert n_test == 20
    assert correct / n_test == stats["test_metrics"]["accuracy"]


def test_model_rejects_overlapping_game_ids_before_training():
    import pytest
    rows = [
        _row(game_id="same", started_at="2025-01-01T00:00:00Z"),
        _row(game_id="same", started_at="2026-01-01T00:00:00Z"),
    ]
    champs = sorted(set(rows[0]["blue_picks"] + rows[0]["red_picks"]))
    with pytest.raises(ValueError, match="overlap"):
        agg.build_model(rows, {c: i for i, c in enumerate(champs)},
                        {c: c for c in champs})


def test_model_rejects_string_split_with_wrong_timezone_order():
    import pytest
    rows = [_row(started_at="2025-12-31T23:30:00-01:00")]
    champs = sorted(set(rows[0]["blue_picks"] + rows[0]["red_picks"]))
    with pytest.raises(ValueError, match="train"):
        agg.build_model(rows, {c: i for i, c in enumerate(champs)},
                        {c: c for c in champs})


def test_every_picked_champion_has_a_role():
    # The 155 champions with games_played > 0 in meta/characters.csv.
    import csv
    import os
    path = os.path.expanduser(
        "~/workspace/cloud9/data/raw/meta/characters.csv")
    picked = []
    with open(path, newline="", encoding="utf-8") as fh:
        for row in csv.DictReader(fh):
            if row.get("title") == "lol" and int(row["games_played"]) > 0:
                picked.append(row["name"])
    assert len(picked) == 155
    unmapped = [c for c in picked if role_of(c) == "unknown"]
    assert unmapped == [], f"champions without a role: {unmapped}"
    assert set(CHAMPION_ROLE) >= set(picked)


def test_graves_has_a_role():
    """Regression: Graves is picked/banned in clean games but has no row
    in characters.csv, so the characters.csv-based role test above never
    sees it. It must still map to a role (jungle) or meta.json ships it
    as "unknown"."""
    assert role_of("Graves") == "jungle"


def test_fearless_pool_locked_counts():
    rows = [
        _row(game_id="g1", gn=1),
        _row(game_id="g2", gn=2,
             blue_picks=["K", "L", "M", "N", "O"],
             red_picks=["P", "Q", "R", "S", "T"]),
    ]
    champ_index = {c: i for i, c in enumerate(
        sorted({*rows[0]["blue_picks"], *rows[0]["red_picks"],
                *rows[1]["blue_picks"], *rows[1]["red_picks"]}))}
    out = agg.build_fearless_pool(rows, champ_index)
    # Before Game 2, 10 distinct champions are locked.
    assert out["pool_shrink"]["2"]["avg_locked_before_game"] == 10.0
    assert out["teams"]["T1"]["by_game"]["2"]["avg_locked"] == 10.0


def test_fearless_pool_tiebreaks_are_deterministic():
    """most_locked / transitions lists must be in canonical order
    (count desc, champion index asc). Counter insertion order here
    follows set iteration (hash order), so most_common() picked
    different tied champions on different runs (fearless_pool.json was
    28,238 bytes in one run and 28,213 in the next)."""
    rows = [
        _row(game_id="g1", gn=1),
        _row(game_id="g2", gn=2,
             blue_picks=["K", "L", "M", "N", "O"],
             red_picks=["P", "Q", "R", "S", "T"]),
        _row(game_id="g3", series_id="S2", gn=1),
        _row(game_id="g4", series_id="S2", gn=2,
             blue_picks=["K", "L", "M", "N", "O"],
             red_picks=["P", "Q", "R", "S", "T"]),
    ]
    champs = sorted({c for r in rows
                     for c in r["blue_picks"] + r["red_picks"]})
    champ_index = {c: i for i, c in enumerate(champs)}
    out = agg.build_fearless_pool(rows, champ_index)
    for team in out["teams"].values():
        for cell in team["by_game"].values():
            ml = cell["most_locked"]
            assert ml == sorted(ml, key=lambda x: (-x[1], x[0]))
        assert team["transitions"] == sorted(
            team["transitions"], key=lambda t: (-t[2], t[0], t[1]))
    assert out["global_transitions"] == sorted(
        out["global_transitions"], key=lambda t: (-t[2], t[0], t[1]))


def test_resolve_jungler_prefers_player_far_from_adc():
    """Rell support + Skarner jungle: the jungler is the candidate
    farthest from the ADC in the first 120 s, not the first one seen."""
    players = {
        "p1": ("HamBak", "Skarner"),   # jungle
        "p2": ("Pollu", "Rell"),       # support flexing a jungle champ
        "p3": ("Jiwoo", "Ezreal"),     # adc
    }
    # ADC sits bot lane (high x, low y). Support hugs the ADC; the
    # jungler clears top side (low x, high y).
    waypoints = {
        "p1": {b: (200, 800) for b in range(0, 25, 5)},
        "p2": {b: (820, 180) for b in range(0, 25, 5)},
        "p3": {b: (800, 150) for b in range(0, 25, 5)},
    }
    assert agg._resolve_jungler(players, waypoints) == "p1"


def test_resolve_jungler_single_candidate():
    players = {"p1": ("Sponge", "Sejuani"), "p3": ("Aiming", "Kai'Sa")}
    waypoints = {"p1": {b: (300, 700) for b in range(0, 25, 5)},
                 "p3": {b: (800, 150) for b in range(0, 25, 5)}}
    assert agg._resolve_jungler(players, waypoints) == "p1"


def test_resolve_jungler_none_without_candidate():
    players = {"p3": ("Aiming", "Kai'Sa")}
    waypoints = {"p3": {b: (800, 150) for b in range(0, 25, 5)}}
    assert agg._resolve_jungler(players, waypoints) is None


def test_resolve_jungler_prefers_roamer_over_top_lane_flex():
    """Gragas top + Xin Zhao jungle: the top laner sits on the top lane
    (y > 850) while the jungler roams the quadrants."""
    players = {
        "p1": ("Rich", "Gragas"),      # top flexing a jungle champ
        "p2": ("Sponge", "Xin Zhao"),  # jungle
        "p3": ("Aiming", "Kalista"),   # adc
    }
    waypoints = {
        "p1": {b: (300, 900) for b in range(0, 25, 5)},   # top lane
        "p2": {b: (250, 700) for b in range(0, 25, 5)},   # top-side jungle
        "p3": {b: (800, 150) for b in range(0, 25, 5)},   # bot lane
    }
    assert agg._resolve_jungler(players, waypoints) == "p2"


def test_region_fractions():
    top, mid, bot = agg._region_fractions({b: (300, 900) for b in range(5)})
    assert top == 1.0 and mid == 0.0 and bot == 0.0
    top, mid, bot = agg._region_fractions({b: (250, 700) for b in range(5)})
    assert (top, mid, bot) == (0.0, 0.0, 0.0)
    top, mid, bot = agg._region_fractions({b: (500, 500) for b in range(5)})
    assert mid == 1.0
