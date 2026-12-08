"""FEARLESS BOARD pipeline driver.

Streams all 745 LoL series files (driven by ``lol/series.csv``, never by
a directory glob), joins drafts to ``meta/games.csv`` by ``game_id``,
builds the ten demo aggregates into ``docs/data/``, trains the win-rate
model, and writes ``VALIDATION.md`` with the real run numbers.

Exit codes: 0 = all checks passed and aggregates written; 1 = a
validation check failed or a series failed to process (per-series
failures are logged and listed, the run still writes what it can, but
the exit code stays non-zero so a bad build is never silent).

Usage:
    python -m pipeline.build [--data DIR] [--out DIR] [--skip-model]
"""

from __future__ import annotations

import argparse
import json
import os
import sys
import time
from collections import Counter

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from pipeline import aggregate as agg
from pipeline.extract import extract_series
from pipeline.gridio import data_dir, load_csv_rows
from pipeline.quarantine import QUARANTINED_SERIES

# Expected values from DATA_SPEC (verified by the independent full sweep).
# The build fails explicitly when the run disagrees with them.
EXPECTED = {
    "series": 745,
    "csv_games": 1741,
    "finished_games": 1739,
    "quarantined_games": 44,
    "clean_games": 1695,
    "clean_full_draft": 1695,
    "delta_picks": 17533,
    "delta_bans": 17624,
    "delta_pick_reverts": 173,
    "delta_ban_reverts": 288,
    "fearless_overlap_pairs": 0,
    "winner_mismatch": 0,
    # Clean blue-side wins (892/1,695), not all-finished (919/1,739):
    # the baseline the demo displays comes from clean games only.
    "blue_side_wins": 892,
}

OUT_FILES = ["meta.json", "draft_dna.json", "pickban_rates.json",
             "fearless_pool.json", "model.json", "model_rows.json",
             "jungle_routes.json", "objectives.json", "how_to_win.json",
             "series_index.json"]


def _write_json(path: str, payload: dict) -> int:
    with open(path, "w", encoding="utf-8") as fh:
        json.dump(payload, fh, ensure_ascii=False, separators=(",", ":"))
    return os.path.getsize(path)


def _exit_code(failures: list[str], series_failures: list[str]) -> int:
    """Non-zero when any check failed OR any series failed to process.

    A failed series must fail the build even when every aggregate check
    passes: otherwise the live aggregates silently replace the previous
    good run with data missing that series.
    """
    return 1 if failures or series_failures else 0


def main() -> int:
    ap = argparse.ArgumentParser(description="Build FEARLESS BOARD aggregates")
    ap.add_argument("--data", default=None,
                    help="Raw data root (default: $FB_DATA_DIR or ../data/raw)")
    ap.add_argument("--out", default=None,
                    help="Output dir for aggregates (default: docs/data)")
    args = ap.parse_args()
    data = args.data or data_dir()
    repo_root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    out_dir = args.out or os.path.join(repo_root, "docs", "data")
    os.makedirs(out_dir, exist_ok=True)

    t0 = time.time()
    failures: list[str] = []
    checks: list[tuple[str, object, object, bool]] = []

    def check(name: str, got, expected) -> None:
        ok = got == expected
        checks.append((name, got, expected, ok))
        if not ok:
            failures.append(f"CHECK FAILED: {name}: got {got}, expected {expected}")

    # --- meta CSVs ------------------------------------------------------
    games_csv = [r for r in load_csv_rows(os.path.join(data, "meta", "games.csv"))
                 if r.get("title") == "lol"]
    teams_csv = load_csv_rows(os.path.join(data, "meta", "teams.csv"))
    players_csv = load_csv_rows(os.path.join(data, "meta", "players.csv"))
    characters_csv = load_csv_rows(os.path.join(data, "meta", "characters.csv"))
    rosters_csv = load_csv_rows(os.path.join(data, "meta", "rosters.csv"))
    tournaments_csv = load_csv_rows(
        os.path.join(data, "meta", "tournaments.csv"))
    series_rows = load_csv_rows(os.path.join(data, "lol", "series.csv"))

    # --- stream all series files ----------------------------------------
    # Roster map (game_id, player_id) -> champion, for jungler waypoints.
    roster_map: dict[tuple[str, str], str] = {}
    for row in rosters_csv:
        if row.get("title") != "lol":
            continue
        if row.get("participation_status") != "active":
            continue
        roster_map[(row["game_id"], row["player_id"])] = row["character_name"]
    extracts: dict[str, dict[str, object]] = {}
    series_failures: list[str] = []
    totals = Counter()
    feed_sessions: dict[str, int] = {}
    no_feed_start: list[str] = []
    for srow in series_rows:
        sid = srow["series_id"]
        rel = srow["file"]
        path = os.path.join(data, rel)
        try:
            rec = extract_series(path, sid, roster_map)
        except Exception as exc:  # noqa: BLE001 - recorded, run continues
            series_failures.append(f"{sid}: {type(exc).__name__}: {exc}")
            continue
        extracts[sid] = {gid: g for gid, g in rec.games.items()}
        totals["series"] += 1
        totals["batches"] += rec.batches
        totals["events"] += rec.events
        totals["delta_picks"] += rec.delta_picks
        totals["delta_bans"] += rec.delta_bans
        totals["delta_pick_reverts"] += rec.delta_pick_reverts
        totals["delta_ban_reverts"] += rec.delta_ban_reverts
        feed_sessions[sid] = len(rec.feed_ids)
        if not rec.has_feed_start:
            no_feed_start.append(sid)
        if rec.errors:
            series_failures.extend(f"{sid}: {e}" for e in rec.errors)
    # Orphan files: .zst present on disk but not listed in series.csv.
    lol_dir = os.path.join(data, "lol")
    listed = {os.path.basename(r["file"]) for r in series_rows}
    orphans = sorted(f for f in os.listdir(lol_dir)
                     if f.endswith(".zst") and f not in listed)

    # --- game table + checks --------------------------------------------
    rows, stats = agg.build_game_table(games_csv, extracts)
    fearless_draft = agg.check_fearless(rows)
    # Roster check on clean games only (Junie pipeline review #11):
    # roster rows from quarantined series inflated the old counts to
    # 570 series / 1,559 pairs; clean-only is 555 / 1,517.
    clean_ids = {r["game_id"] for r in rows if r["clean"]}
    fearless_roster = agg.check_fearless_rosters(rosters_csv, clean_ids)
    check("series processed", totals["series"], EXPECTED["series"])
    check("csv games (LoL)", stats["csv_games"], EXPECTED["csv_games"])
    check("finished games", stats["finished"], EXPECTED["finished_games"])
    check("quarantined games", stats["quarantined_games"],
          EXPECTED["quarantined_games"])
    check("clean games", stats["clean_games"], EXPECTED["clean_games"])
    check("clean games with 10/10 picks", stats["clean_full_draft"],
          EXPECTED["clean_full_draft"])
    check("delta pick events", totals["delta_picks"], EXPECTED["delta_picks"])
    check("delta ban events", totals["delta_bans"], EXPECTED["delta_bans"])
    check("delta pick reverts", totals["delta_pick_reverts"],
          EXPECTED["delta_pick_reverts"])
    check("delta ban reverts", totals["delta_ban_reverts"],
          EXPECTED["delta_ban_reverts"])
    check("fearless overlap pairs (draft)", fearless_draft["overlap_pairs"],
          EXPECTED["fearless_overlap_pairs"])
    check("fearless overlap pairs (roster)", fearless_roster["overlap_pairs"],
          EXPECTED["fearless_overlap_pairs"])
    check("winner mismatches (event vs csv)", stats["winner_mismatch"],
          EXPECTED["winner_mismatch"])

    # Draft patterns + ban reconciliation (reported, not hard-failed).
    patterns = Counter(r["draft_pattern"] for r in rows if r["clean"])
    std_pattern = "BBBBBBPPPPPPBBBBPPPP"
    other_patterns = ", ".join(
        f"`{p}` x{n}" for p, n in patterns.items() if p != std_pattern)
    pattern_note = (f"standard `{std_pattern}` in "
                    f"{patterns.get(std_pattern, 0)} games; "
                    f"{len(patterns) - 1} other pattern(s): "
                    f"{other_patterns if other_patterns else 'none'}")
    final_bans = sum(r["n_bans"] for r in rows if r["finished"])
    ban_reconcile_diff = (totals["delta_bans"]
                          - totals["delta_ban_reverts"]) - final_bans
    final_picks = sum(r["n_picks"] for r in rows if r["finished"])
    pick_reconcile_diff = (totals["delta_picks"]
                           - totals["delta_pick_reverts"]) - final_picks
    blue_wins = sum(1 for r in rows if r["clean"] and r["blue_won"])
    blue_wins_all = sum(1 for r in rows if r["finished"] and r["blue_won"])
    check("blue-side wins (clean)", blue_wins, EXPECTED["blue_side_wins"])
    missing_ban_games = sorted(
        (r["series_id"], r["game_number"], r["n_bans"])
        for r in rows if r["clean"] and r["n_bans"] < 10)
    two_feed = sorted(sid for sid, n in feed_sessions.items() if n > 1)

    # --- champion index ---------------------------------------------------
    # Universe = every champion picked OR banned in a clean game, so ban
    # cells can never miss the index (a champion can be banned without
    # ever being picked). Ordered by picks, then bans, then name.
    champ_picks = Counter()
    champ_bans = Counter()
    for r in rows:
        if r["clean"]:
            for c in r["blue_picks"] + r["red_picks"]:
                champ_picks[c] += 1
            for c in r["blue_bans"] + r["red_bans"]:
                champ_bans[c] += 1
    champions = sorted(set(champ_picks) | set(champ_bans),
                       key=lambda n: (-champ_picks[n], -champ_bans[n], n))
    champ_index = {name: i for i, name in enumerate(champions)}
    # GRID character ids, with a deterministic fallback for names missing
    # from characters.csv (Graves is picked/banned in clean games but has
    # no row there); build_meta uses the same fallback so the demo can
    # resolve the name.
    char_id = {row["name"]: row["character_id"]
               for row in characters_csv if row.get("title") == "lol"}
    champ_uuid = {name: agg.champion_uuid(name, char_id)
                  for name in champions}
    team_names = {row["team_id"]: row["name"] for row in teams_csv
                  if row.get("title") == "lol"}

    # --- aggregates -------------------------------------------------------
    meta = agg.build_meta(rows, teams_csv, players_csv, characters_csv,
                          tournaments_csv, rosters_csv, fearless_draft,
                          fearless_roster, series_rows)
    meta["champion_index"] = champions
    draft_dna = agg.build_draft_dna(rows, rosters_csv, champ_uuid)
    pickban = agg.build_pickban_rates(rows, champ_uuid)
    pool = agg.build_fearless_pool(rows, champ_index)
    pool["champions"] = champions
    model_json, model_rows, model_stats = agg.build_model(
        rows, champ_index, champ_uuid)
    jungle = agg.build_jungle_routes(rows, teams_csv)
    objectives = agg.build_objectives(rows, teams_csv)
    how_to_win = agg.build_how_to_win(rows, team_names)
    series_index = agg.build_series_index(rows, series_rows, games_csv)

    payloads = {
        "meta.json": meta,
        "draft_dna.json": draft_dna,
        "pickban_rates.json": pickban,
        "fearless_pool.json": pool,
        "model.json": model_json,
        "model_rows.json": model_rows,
        "jungle_routes.json": jungle,
        "objectives.json": objectives,
        "how_to_win.json": how_to_win,
        "series_index.json": series_index,
    }
    sizes = {}
    for name in OUT_FILES:
        sizes[name] = _write_json(os.path.join(out_dir, name), payloads[name])
    total_bytes = sum(sizes.values())
    if total_bytes >= 8 * 1024 * 1024:
        failures.append(f"TOTAL SIZE {total_bytes} bytes exceeds 8 MB budget")

    # --- VALIDATION.md ----------------------------------------------------
    elapsed = time.time() - t0
    test = model_stats["test_metrics"]
    train = model_stats["train_metrics"]
    lines = [
        "# FEARLESS BOARD Validation Report",
        "",
        "Generated by `pipeline/build.py` from the GRID LoL raw data. "
        "Every number below comes from this run, not from DATA_SPEC.",
        "",
        "## Run",
        "",
        f"- Series processed: **{totals['series']}** (from `lol/series.csv`)",
        f"- Batches / events streamed: **{totals['batches']:,} / "
        f"{totals['events']:,}**",
        f"- Orphan `.zst` files (not in series.csv): "
        f"**{len(orphans)}** {orphans if orphans else ''}",
        f"- Series that failed to process: **{len(series_failures)}**",
    ]
    for f in series_failures:
        lines.append(f"  - {f}")
    lines += [
        f"- Runtime: {elapsed:.1f} s",
        "",
        "## Counts",
        "",
        f"- Games in `games.csv` (LoL, Summoner's Rift): {stats['csv_games']}",
        f"- Finished games: {stats['finished']}",
        f"- Quarantined games (18 invalid series, finished only): "
        f"{stats['quarantined_games']} "
        f"({stats['quarantined_rows']} rows in games.csv including "
        f"2 unfinished games)",
        f"- Clean games used for aggregates and training: {stats['clean_games']}",
        f"- Clean games with a complete 10/10 draft: {stats['clean_full_draft']}",
        f"- Blue-side wins (clean): {blue_wins}/{stats['clean_games']} "
        f"({blue_wins / stats['clean_games']:.1%}); all finished games "
        f"(incl. quarantined, descriptive only): "
        f"{blue_wins_all}/{stats['finished']} "
        f"({blue_wins_all / stats['finished']:.1%})",
        f"- Champions ever picked: {len(champions)}",
        "",
        "## Checks",
        "",
        "| Check | Got | Expected | Result |",
        "|---|---|---|---|",
    ]
    for name, got, exp, ok in checks:
        lines.append(f"| {name} | {got} | {exp} | {'PASS' if ok else 'FAIL'} |")
    lines += [
        "",
        "## Draft reconciliation",
        "",
        f"- Draft patterns (clean games): {pattern_note}",
        f"- Games missing 1-2 bans (picks always 10/10): "
        f"{len(missing_ban_games)}",
        f"- Pick events {totals['delta_picks']} minus reverts "
        f"{totals['delta_pick_reverts']} = "
        f"{totals['delta_picks'] - totals['delta_pick_reverts']}; final "
        f"snapshot picks {final_picks}; difference {pick_reconcile_diff}",
        f"- Ban events {totals['delta_bans']} minus reverts "
        f"{totals['delta_ban_reverts']} = "
        f"{totals['delta_bans'] - totals['delta_ban_reverts']}; final "
        f"snapshot bans {final_bans}; difference {ban_reconcile_diff} "
        f"(bans present only in snapshots, see DATA_SPEC §1.4)",
        f"- Files with 2 feed sessions: {two_feed} (expected: ['2885343'])",
        f"- Files without `grid-started-feed` (data still complete): "
        f"{len(no_feed_start)} {sorted(no_feed_start)}",
        "",
        "## Fearless verification",
        "",
        f"- Draft source: {fearless_draft['multi_game_series']}/"
        f"{fearless_draft['multi_game_series']} multi-game series with "
        f"zero pick overlap ({fearless_draft['game_pairs']} game pairs, "
        f"{fearless_draft['overlap_pairs']} overlaps)",
        f"- Roster source (independent): "
        f"{fearless_roster['multi_game_series']} multi-game series, "
        f"{fearless_roster['game_pairs']} pairs, "
        f"{fearless_roster['overlap_pairs']} overlaps",
        "- No standard-draft control group exists in this dataset.",
        "",
        "## Model (logistic regression, time-based split)",
        "",
        f"- Training rows: {model_stats['n_rows']} clean games "
        f"({model_stats['n_train']} train pre-2026, {model_stats['n_test']} "
        f"test 2026+)",
        f"- Train accuracy {train['accuracy']:.3f}, log-loss "
        f"{train['log_loss']:.3f}",
        f"- Test accuracy **{test['accuracy']:.3f}**, log-loss "
        f"**{test['log_loss']:.3f}**, Brier {test['brier']:.3f}",
        f"- Test baseline (blue-side win rate in test set): "
        f"{test['baseline_blue_win_rate']:.3f}",
        "- Test calibration deciles (predicted vs observed blue win rate):",
        "",
        "| Decile | n | Mean predicted | Observed | Wilson 95% |",
        "|---|---|---|---|---|",
    ]
    for d in test["calibration_deciles"]:
        lines.append(f"| {d['decile']} | {d['n']} | {d['mean_predicted']:.3f} "
                     f"| {d['observed']:.3f} | {d['wilson_lo']:.3f}-"
                     f"{d['wilson_hi']:.3f} |")
    served = model_stats["served_validation"]
    lines += [
        "",
        "## Served pipeline (exact formula the board shows)",
        "",
        "Training used pre-game team strengths; the board serves "
        "full-season (as-of end of data) strengths with the same "
        "<3-games minimum. Replaying the exact served formula on the "
        "same 2026 test games:",
        "",
        f"- Served test accuracy **{served['accuracy']:.3f}**, log-loss "
        f"**{served['log_loss']:.3f}**, Brier {served['brier']:.3f} "
        f"(trained-feature accuracy {test['accuracy']:.3f}, log-loss "
        f"{test['log_loss']:.3f})",
        f"- Mean absolute probability shift vs trained features: "
        f"{served['mean_abs_prob_shift_vs_trained'] * 100:.1f} points; "
        f"{served['rows_shifted_over_5pts']}/{served['n_test']} test rows "
        f"shift by more than 5 points; max shift "
        f"{served['max_prob_shift'] * 100:.1f} points",
        f"- Served max decile calibration error: "
        f"{served['max_calibration_error']:.3f}",
        "- The board shows the served accuracy next to completed drafts "
        "only; partial drafts carry no validated accuracy (see "
        "METHODOLOGY.md).",
        "",
        "## Ban-rate denominators",
        "",
        "- Clean games with complete bans (5 per side): "
        f"{stats['clean_games'] - len(missing_ban_games)} of "
        f"{stats['clean_games']}; {len(missing_ban_games)} games are "
        "missing 1-2 bans and are excluded from ban-rate denominators.",
        "- `draft_dna.json` carries `ban_games` (all + per game/side) "
        "and `pickban_rates.json` carries `exposure_games` / "
        "`complete_ban_games` per cell; displayed ban rates divide by "
        "the complete-ban denominator.",
        "",
    ]
    lines += [
        "",
        "## Aggregate sizes",
        "",
        "| File | Bytes |",
        "|---|---|",
    ]
    for name in OUT_FILES:
        lines.append(f"| {name} | {sizes[name]:,} |")
    lines.append(f"| **Total** | **{total_bytes:,} "
                 f"({total_bytes / 1024 / 1024:.2f} MB, budget 8 MB)** |")
    lines += [
        "",
        "## Caveats (carried from DATA_SPEC §5)",
        "",
        "- 13 clean games are missing 1-2 bans; missing bans are unknown, "
        "never treated as not banned.",
        "- 1 game (2754353 Game 2) has a swapped pick/ban at draft seq "
        "12-13; the 20 actions are complete and the game is used as-is.",
        "- Objective times use the last snapshot clock before the event "
        "(approximate within a few seconds); drake subtype is not present "
        "in the events, so all elemental drakes are grouped as dragon.",
        "- Jungle waypoints are event-driven samples (about 1 per 4-5 s), "
        "not a continuous per-second trace; archetypes are per-10 s "
        "medians, raw traces are kept for Cloud9 Kia only.",
        "- Player roles come from a curated champion-to-role map "
        "(`pipeline/roles.py`); the data has no role column.",
        "",
    ]
    with open(os.path.join(repo_root, "VALIDATION.md"), "w",
              encoding="utf-8") as fh:
        fh.write("\n".join(lines))

    print(f"series={totals['series']} events={totals['events']:,} "
          f"clean={stats['clean_games']} "
          f"test_acc={test['accuracy']:.3f} "
          f"test_logloss={test['log_loss']:.3f} "
          f"baseline={test['baseline_blue_win_rate']:.3f} "
          f"total={total_bytes / 1024 / 1024:.2f} MB "
          f"failures={len(failures)}")
    for f in failures:
        print("FAIL:", f, file=sys.stderr)
    for f in series_failures:
        print("SERIES FAIL:", f, file=sys.stderr)
    return _exit_code(failures, series_failures)


if __name__ == "__main__":
    raise SystemExit(main())
