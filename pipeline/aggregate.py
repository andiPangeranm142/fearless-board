"""Build the ten demo aggregates from extracted series data + meta CSVs.

All aggregates are built from the 1,695 clean games only (1,739 finished
games minus the 44 quarantined games, DATA_SPEC §5.1/§6.2). Quarantined
series still appear in ``meta.json`` (as the quarantine list) and in
``series_index.json`` (flagged), so the demo can explain the missing games.

Only non-zero cells are stored (sparse arrays), and position traces are
kept for Cloud9 Kia only; everything else is archetype medians. That is
what keeps the total under 8 MB.
"""

from __future__ import annotations

import math
import statistics
from collections import Counter, defaultdict

from .model import (compute_winrate_strength, evaluate,
                    validate_evaluation_split, wilson_interval)
from .quarantine import QUARANTINED_SERIES, is_quarantined
from .roles import JUNGLE_FLEX, role_of

C9_TEAM_ID = "47351"
SPLIT_DATE = "2026-01-01T00:00:00Z"
# L2 strength selected by an inner time-based split of the 2025 train
# set (fit on patches up to 15.11, validate on 15.14-15.18): L2=3
# gives the best validation log-loss (0.661) for the symmetric model
# (vs 0.664 at L2=1, 0.663 at L2=10). The 2026 test set is never used
# for this choice.
MODEL_L2 = 3.0


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------


def _median_or_none(values: list[float]) -> float | None:
    if not values:
        return None
    return round(statistics.median(values), 1)


def _quartiles(values: list[float]) -> dict[str, float | None]:
    if not values:
        return {"median": None, "p25": None, "p75": None, "n": 0}
    med = round(statistics.median(values), 1)
    if len(values) == 1:
        return {"median": med, "p25": med, "p75": med, "n": 1}
    qs = statistics.quantiles(values, n=4, method="inclusive")
    return {"median": med,
            "p25": round(qs[0], 1), "p75": round(qs[2], 1), "n": len(values)}


def _uuid_fallback(name: str) -> str:
    slug = "".join(ch if ch.isalnum() else "-" for ch in name.lower())
    return f"missing-{slug}"


def champion_uuid(name: str, char_id: dict[str, str]) -> str:
    """GRID character id for a champion name, with a deterministic
    fallback for names missing from characters.csv. Graves is picked and
    banned in clean games but has no row in characters.csv (155 names
    there vs 156 champions in drafts), so a bare lookup would crash the
    build. The same fallback is used in meta.json and in the draft
    aggregates, so the demo resolves the name either way."""
    if char_id.get(name):
        return char_id[name]
    return _uuid_fallback(name)


# ---------------------------------------------------------------------------
# Game table
# ---------------------------------------------------------------------------


def build_game_table(games_csv: list[dict], extracts: dict) -> tuple[list[dict], dict]:
    """Join games.csv (LoL) with extracted drafts into one row per game.

    Returns (rows, stats). Rows carry both csv facts and draft facts;
    ``clean`` marks finished, non-quarantined games.
    """
    rows: list[dict] = []
    stats: dict[str, int] = {
        "csv_games": 0, "finished": 0, "quarantined_rows": 0,
        "quarantined_games": 0,
        "clean_games": 0, "clean_full_draft": 0, "clean_missing_bans": 0,
        "winner_mismatch": 0,
    }
    for g in games_csv:
        if g.get("map") != "Summoner's Rift":
            continue
        stats["csv_games"] += 1
        gid = g["game_id"]
        sid = g["series_id"]
        ext = extracts.get(sid, {}).get(gid)
        draft = sorted(ext.draft, key=lambda a: a.seq) if ext else []
        picks = [a for a in draft if a.kind == "pick"]
        bans = [a for a in draft if a.kind == "ban"]
        blue_id = g["team1_id"] if g["team1_side"] == "blue" else g["team2_id"]
        red_id = g["team2_id"] if g["team1_side"] == "blue" else g["team1_id"]
        finished = g.get("finished") == "True"
        if finished:
            stats["finished"] += 1
        quarantined = is_quarantined(sid)
        if quarantined:
            stats["quarantined_rows"] += 1
            if finished:
                stats["quarantined_games"] += 1
        clean = finished and not quarantined
        if clean:
            stats["clean_games"] += 1
        blue_picks = [a.champion for a in picks if a.team_id == blue_id]
        red_picks = [a.champion for a in picks if a.team_id == red_id]
        blue_bans = [a.champion for a in bans if a.team_id == blue_id]
        red_bans = [a.champion for a in bans if a.team_id == red_id]
        pattern = "".join("P" if a.kind == "pick" else "B" for a in draft)
        if clean and len(blue_picks) == 5 and len(red_picks) == 5:
            stats["clean_full_draft"] += 1
        if clean and len(bans) < 10:
            stats["clean_missing_bans"] += 1
        winner_event = ext.winner_team_id if ext else None
        winner_csv = g.get("winner_team_id") or None
        if winner_event and winner_csv and winner_event != winner_csv:
            stats["winner_mismatch"] += 1
        rows.append({
            "game_id": gid, "series_id": sid,
            "game_number": int(g["game_number"]),
            "patch": g.get("patch") or None,
            "started_at": g.get("started_at") or "",
            "finished": finished,
            "quarantined": quarantined,
            "clean": clean,
            "blue_team_id": blue_id, "red_team_id": red_id,
            "blue_won": winner_csv == blue_id if winner_csv else None,
            "winner_team_id": winner_csv,
            "blue_picks": blue_picks, "red_picks": red_picks,
            "blue_bans": blue_bans, "red_bans": red_bans,
            "draft_pattern": pattern,
            "n_picks": len(picks), "n_bans": len(bans),
            "objectives": ext.objectives if ext else [],
            "jungle_waypoints": ext.jungle_waypoints if ext else {},
            "roster_players": ext.roster_players if ext else {},
        })
    return rows, dict(stats)


def check_fearless(rows: list[dict]) -> dict:
    """Verify zero pick overlap between games of the same series.

    Uses draft picks (primary source). Returns counts; any overlap pair
    is a hard failure for the build (clean-only: 555/555, 0 pairs).
    """
    by_series: dict[str, dict[int, set[str]]] = defaultdict(dict)
    for r in rows:
        if not r["clean"]:
            continue
        picks = set(r["blue_picks"]) | set(r["red_picks"])
        if picks:
            by_series[r["series_id"]][r["game_number"]] = picks
    multi = 0
    pairs = 0
    overlap_pairs = 0
    overlap_series: list[str] = []
    for sid, games in by_series.items():
        gns = sorted(games)
        if len(gns) < 2:
            continue
        multi += 1
        for i in range(len(gns)):
            for j in range(i + 1, len(gns)):
                pairs += 1
                if games[gns[i]] & games[gns[j]]:
                    overlap_pairs += 1
                    overlap_series.append(sid)
    return {"multi_game_series": multi, "game_pairs": pairs,
            "overlap_pairs": overlap_pairs, "overlap_series": overlap_series}


def check_fearless_rosters(rosters_csv: list[dict],
                           clean_game_ids: set | None = None) -> dict:
    """Independent Fearless check from rosters.csv (active rows only).

    When ``clean_game_ids`` is given, only roster rows from clean games
    count: roster rows from quarantined series must not inflate the
    multi-game series / pair counts (Junie pipeline review #11).
    """
    by_series: dict[str, dict[int, set[str]]] = defaultdict(dict)
    for row in rosters_csv:
        if row.get("title") != "lol":
            continue
        if row.get("participation_status") != "active":
            continue
        if clean_game_ids is not None and row["game_id"] not in clean_game_ids:
            continue
        sid = row["series_id"]
        gn = int(row["game_number"])
        by_series[sid].setdefault(gn, set()).add(row["character_name"])
    multi = pairs = overlap = 0
    for sid, games in by_series.items():
        gns = sorted(games)
        if len(gns) < 2:
            continue
        multi += 1
        for i in range(len(gns)):
            for j in range(i + 1, len(gns)):
                pairs += 1
                if games[gns[i]] & games[gns[j]]:
                    overlap += 1
    return {"multi_game_series": multi, "game_pairs": pairs,
            "overlap_pairs": overlap}


# ---------------------------------------------------------------------------
# meta.json
# ---------------------------------------------------------------------------

# Curated short tags for the demo UI (standard LoL esports abbreviations
# where they exist; otherwise a sensible abbreviation of the name).
TEAM_TAGS = {
    "Karmine Corp": "KC", "Cloud9 Kia": "C9", "Movistar KOI": "KOI",
    "Dplus KIA": "DK", "G2 Esports": "G2", "Fnatic": "FNC",
    "Gen.G Esports": "GEN", "NONGSHIM RED FORCE": "NS",
    "FlyQuest": "FLY", "Hanwha Life Esports": "HLE",
    "Team Liquid Alienware": "TL", "KT Rolster": "KT", "T1": "T1",
    "GIANTX": "GX", "BNK FearX": "FOX", "Team Vitality": "VIT",
    "OKSavingsBank BRION": "BRO", "DRX": "DRX", "LYON": "LYN",
    "Shopify Rebellion": "SR", "DN FREECS": "DNF",
    "Team Heretics": "TH", "Disguised": "DSG", "Shifters": "SHF",
    "100 Thieves": "100T", "Dignitas": "DIG", "SK Gaming": "SK",
    "RED Kalunga": "RED", "Pain Gaming": "PNG",
    "Vivo Keyd Stars": "VKS", "LOUD": "LLL", "FURIA": "FUR",
    "Isurus": "ISG", "Natus Vincere": "NAVI", "Sentinels": "SEN",
    "LEVIATÁN": "LEV", "Fluxo W7M": "FLX", "Rogue": "RGE",
    "Maryville University": "MU", "Karmine Corp Blue": "KCB",
    "Los Ratones": "LR", "Cupid Esports": "CUP", "Fuego": "FUE",
    "Zeu5 Esports": "Z5", "TBD-1": "TBD",
}


def team_tag(name: str) -> str:
    if name in TEAM_TAGS:
        return TEAM_TAGS[name]
    words = [w for w in name.replace(".", "").split() if w]
    tag = "".join(w[0] for w in words if w[0].isalpha())[:3].upper()
    return tag or "TBD"


def build_meta(rows, teams_csv, players_csv, characters_csv,
               tournaments_csv, rosters_csv, fearless_draft, fearless_roster,
               series_rows) -> dict:
    clean = [r for r in rows if r["clean"]]
    champ_picks: Counter = Counter()
    champ_bans: Counter = Counter()
    champ_wins: Counter = Counter()
    for r in clean:
        for c in r["blue_picks"] + r["red_picks"]:
            champ_picks[c] += 1
        for c in r["blue_bans"] + r["red_bans"]:
            champ_bans[c] += 1
        winners = r["blue_picks"] if r["blue_won"] else r["red_picks"]
        for c in winners:
            champ_wins[c] += 1
    char_id = {row["name"]: row["character_id"]
               for row in characters_csv if row.get("title") == "lol"}
    all_champs = sorted(set(champ_picks) | set(champ_bans),
                        key=lambda n: (-champ_picks[n], -champ_bans[n], n))
    champions = [{
        "id": champion_uuid(name, char_id),
        "name": name,
        "role": role_of(name),
        "picks": champ_picks.get(name, 0),
        "bans": champ_bans.get(name, 0),
        "wins": champ_wins.get(name, 0),
    } for name in all_champs]

    team_games: Counter = Counter()
    team_wins: Counter = Counter()
    for r in clean:
        team_games[r["blue_team_id"]] += 1
        team_games[r["red_team_id"]] += 1
        if r["blue_won"]:
            team_wins[r["blue_team_id"]] += 1
        elif r["blue_won"] is False:
            team_wins[r["red_team_id"]] += 1
    teams = []
    for row in teams_csv:
        if row.get("title") != "lol":
            continue
        tid = row["team_id"]
        teams.append({"id": tid, "name": row["name"],
                      "tag": team_tag(row["name"]),
                      "games": team_games.get(tid, 0),
                      "wins": team_wins.get(tid, 0)})
    teams.sort(key=lambda t: (-t["games"], t["name"]))

    # Player games count clean games only: roster rows from quarantined
    # series inflated 110 of 282 players (up to +14 games) in the old
    # build (Junie pipeline review #11).
    clean_ids = {r["game_id"] for r in clean}
    player_games: Counter = Counter()
    for row in rosters_csv:
        if row.get("title") == "lol" and row.get("participation_status") == "active" \
                and row["game_id"] in clean_ids:
            player_games[row["player_id"]] += 1
    players = []
    for row in players_csv:
        if row.get("title") != "lol":
            continue
        pid = row["player_id"]
        if player_games.get(pid, 0) == 0:
            continue
        players.append({"id": pid, "name": row["name"],
                        "team_id": row.get("latest_team_id") or None,
                        "games": player_games[pid]})
    players.sort(key=lambda p: (-p["games"], p["name"]))

    patches = sorted({r["patch"] for r in clean if r["patch"]})
    tourney: dict[str, dict] = {}
    for row in series_rows:
        key = row["event"]
        tourney.setdefault(key, {"name": key, "series": 0, "games": 0})
        tourney[key]["series"] += 1
    # Games per tournament, clean games only (Junie pipeline review
    # #11: the old build counted every row, inflating 8 tournaments by
    # up to +17 games, e.g. LCK Split 2 2025 showed 240 vs 223 clean).
    series_event = {row["series_id"]: row["event"] for row in series_rows}
    for r in clean:
        ev = series_event.get(r["series_id"])
        if ev in tourney:
            tourney[ev]["games"] += 1
    tournaments = sorted(tourney.values(), key=lambda t: -t["games"])

    # Baseline from clean games only (Junie pipeline review #11: the old
    # build used all finished games, 919/1,739 = 52.85%; clean is
    # 892/1,695 = 52.63%).
    blue_wins = sum(1 for r in clean if r["blue_won"])
    finished_all = sum(1 for r in rows if r["finished"])
    blue_wins_all = sum(1 for r in rows if r["finished"] and r["blue_won"])
    c9_games = [r for r in clean
                if r["blue_team_id"] == C9_TEAM_ID
                or r["red_team_id"] == C9_TEAM_ID]
    c9_wins = sum(1 for r in c9_games
                  if (r["blue_won"] and r["blue_team_id"] == C9_TEAM_ID)
                  or (r["blue_won"] is False
                      and r["red_team_id"] == C9_TEAM_ID))
    starts = sorted(r["started_at"] for r in rows if r["started_at"])
    return {
        "generated_note": "Aggregates from GRID LoL data (745 series, "
                          "1,741 games). Quarantined games excluded.",
        "series_total": len({r["series_id"] for r in rows}),
        "data_version": "grid-lol-2026-12-08",
        "baseline_blue_winrate": round(blue_wins / len(clean), 4) if clean else 0,
        "series_count": len({r["series_id"] for r in rows}),
        "games_total": len(rows),
        "games_finished": finished_all,
        "games_clean": len(clean),
        "date_range": [starts[0][:10], starts[-1][:10]] if starts else [],
        "patches": patches,
        "blue_side_win_rate": round(blue_wins / len(clean), 4) if clean else 0,
        "blue_side_wins": blue_wins,
        # Descriptive all-finished totals, labelled as such: the clean
        # baseline above is the one the demo displays.
        "blue_side_wins_all_finished": blue_wins_all,
        "games_finished_all": finished_all,
        "fearless": {
            "multi_game_series_draft": fearless_draft["multi_game_series"],
            "game_pairs_draft": fearless_draft["game_pairs"],
            "overlap_pairs_draft": fearless_draft["overlap_pairs"],
            "multi_game_series_roster": fearless_roster["multi_game_series"],
            "game_pairs_roster": fearless_roster["game_pairs"],
            "overlap_pairs_roster": fearless_roster["overlap_pairs"],
            "note": "No standard-draft control group exists in this "
                    "dataset: every multi-game series is Fearless.",
        },
        "cloud9_kia": {"team_id": C9_TEAM_ID, "games": len(c9_games),
                       "wins": c9_wins, "losses": len(c9_games) - c9_wins},
        "teams": teams,
        "players": players,
        "champions": champions,
        "tournaments": tournaments,
        "quarantine": {
            "series": sorted(QUARANTINED_SERIES),
            "games": sum(1 for r in rows
                         if r["quarantined"] and r["finished"]),
            "rows_in_games_csv": sum(1 for r in rows if r["quarantined"]),
            "reason": "Series ending invalid (session_valid=False, "
                      "final grid-invalidated-series event). Excluded "
                      "from all aggregates and from model training. The "
                      "row count is higher than the game count because 2 "
                      "quarantined rows are unfinished games.",
        },
    }


# ---------------------------------------------------------------------------
# draft_dna.json / pickban_rates.json
# ---------------------------------------------------------------------------


def build_draft_dna(rows, rosters_csv, champ_uuid) -> dict:
    """Opponent Draft DNA, in the shape ``docs/js/data.js`` consumes.

    Picks/bans are row objects ({champion: uuid, game, side, n, wins})
    so the loader can filter by game and side. Comfort picks are
    per-team (a player on two teams gets one entry per team) with the
    player's name and the role of their most-played champion.
    ``tendencies`` carries the team's game count plus first-pick rate
    (share of games on blue side, which picks first) and counter-pick
    rate (share on red side, which picks last).
    """
    clean = [r for r in rows if r["clean"]]
    # Roster champions are picks by definition, but resolve defensively:
    # a name missing from the caller's map gets the same deterministic
    # fallback meta.json uses, never a KeyError mid-build.
    uuid_of = lambda c: champ_uuid.get(c) or _uuid_fallback(c)  # noqa: E731
    picks: dict = defaultdict(lambda: [0, 0])  # (team, champ, gn, side)
    bans: dict = defaultdict(int)               # (team, champ, gn, side)
    first_pick: dict = defaultdict(int)         # (team, champ)
    team_games: Counter = Counter()
    team_wins: Counter = Counter()
    team_blue_games: Counter = Counter()
    team_by_game: dict = defaultdict(Counter)
    # Complete-ban denominators (Junie pipeline review #12): a team's
    # ban rate must divide by games where that team's bans are complete
    # (5 bans), not by all team games. 13 clean games are missing 1-2
    # bans, so dividing by all games understates ban rates by up to
    # 12.5 points in the worst filtered cell.
    ban_games_all: Counter = Counter()
    ban_games_cell: dict = defaultdict(int)  # (team, game, side) -> n
    for r in clean:
        for tid, won in ((r["blue_team_id"], r["blue_won"]),
                         (r["red_team_id"], not r["blue_won"])):
            team_games[tid] += 1
            if won:
                team_wins[tid] += 1
            team_by_game[tid][r["game_number"]] += 1
        team_blue_games[r["blue_team_id"]] += 1
        for side, tid, plist, blist in (
                ("blue", r["blue_team_id"], r["blue_picks"], r["blue_bans"]),
                ("red", r["red_team_id"], r["red_picks"], r["red_bans"])):
            if len(blist) == 5:
                ban_games_all[tid] += 1
                ban_games_cell[(tid, r["game_number"], side)] += 1
            won = r["blue_won"] if side == "blue" else not r["blue_won"]
            for c in plist:
                cell = picks[(tid, c, r["game_number"], side)]
                cell[0] += 1
                if won:
                    cell[1] += 1
            for c in blist:
                bans[(tid, c, r["game_number"], side)] += 1
        # First pick of the draft is the pick at draft seq 7 (blue picks first).
        if r["blue_picks"]:
            first_pick[(r["blue_team_id"], r["blue_picks"][0])] += 1

    # Comfort picks per (team, player) from rosters (active rows, clean games).
    clean_ids = {r["game_id"] for r in clean}
    game_winner = {r["game_id"]: r["winner_team_id"] for r in clean}
    comfort: dict = defaultdict(Counter)
    comfort_wins: dict = defaultdict(Counter)
    player_names: dict = {}
    for row in rosters_csv:
        if row.get("title") != "lol":
            continue
        if row.get("participation_status") != "active":
            continue
        if row["game_id"] not in clean_ids:
            continue
        key = (row["team_id"], row["player_id"])
        player_names[key] = row["player_name"]
        comfort[key][row["character_name"]] += 1
        if game_winner.get(row["game_id"]) == row["team_id"]:
            comfort_wins[key][row["character_name"]] += 1

    teams_out: dict[str, dict] = {}
    for tid in sorted(team_games):
        pick_rows = [{
            "champion": uuid_of(c), "game": gn, "side": side,
            "n": v[0], "wins": v[1],
        } for (t, c, gn, side), v in sorted(picks.items()) if t == tid]
        ban_rows = [{
            "champion": uuid_of(c), "game": gn, "side": side, "n": n,
        } for (t, c, gn, side), n in sorted(bans.items()) if t == tid]
        fp = [{"champion": uuid_of(c), "n": n}
              for (t, c), n in sorted(first_pick.items(),
                                      key=lambda kv: -kv[1]) if t == tid][:10]
        comfort_rows = []
        for (t, pid), counter in comfort.items():
            if t != tid:
                continue
            for c, n in counter.most_common(3):
                w = comfort_wins[(t, pid)][c]
                comfort_rows.append({
                    "player": player_names.get((t, pid), pid),
                    "role": role_of(c),
                    "champion": uuid_of(c),
                    "n": n,
                    "win_rate": round(w / n, 3) if n else 0.0,
                })
        comfort_rows.sort(key=lambda r: -r["n"])
        games_n = team_games[tid]
        teams_out[tid] = {
            "games": games_n,
            "wins": team_wins[tid],
            # Complete-ban denominators for ban rates: "all" is the
            # team's games with 5 bans; "by_game_side" keys are
            # "game|side" (e.g. "3|red"). Divide displayed ban rates by
            # these, never by "games".
            "ban_games": {
                "all": ban_games_all[tid],
                "by_game_side": {f"{gn}|{side}": n
                                 for (t, gn, side), n
                                 in sorted(ban_games_cell.items())
                                 if t == tid},
            },
            "by_game": {str(gn): n for gn, n in sorted(team_by_game[tid].items())},
            "picks": pick_rows,
            "bans": ban_rows,
            "first_pick": fp,
            "comfort": comfort_rows[:10],
            "tendencies": {
                "games": games_n,
                "first_pick_rate": round(team_blue_games[tid] / games_n, 3),
                "counter_pick_rate": round(
                    1 - team_blue_games[tid] / games_n, 3),
            },
        }
    return {"teams": teams_out}


def build_pickban_rates(rows, champ_uuid) -> dict:
    """Global pick/ban rates as row objects (loader contract).

    Each row is one non-zero cell: {champion: uuid, game, side, patch,
    pick_n, pick_wins, ban_n, games}. ``patch`` is the patch group
    (patches with fewer than 10 games merged into "other").
    ``patch_trend`` carries the per-patch totals per champion.
    """
    clean = [r for r in rows if r["clean"]]
    uuid_of = lambda c: champ_uuid.get(c) or _uuid_fallback(c)  # noqa: E731
    patch_games: Counter = Counter(r["patch"] for r in clean if r["patch"])
    patch_group = {p: (p if n >= 10 else "other")
                   for p, n in patch_games.items()}
    groups = sorted(set(patch_group.values()))
    # Exposure denominators (Junie pipeline review #12/#13): per
    # (game, side, patch group) scope, the number of games in scope and
    # the number with complete bans for that side. ``games`` on a rate
    # row stays the occurrence count (picks + bans of that champion),
    # NOT the exposure denominator; see docs/data/README.md.
    exposure: dict = defaultdict(int)       # (gn, side, pg) -> games
    complete_bans: dict = defaultdict(int)  # (gn, side, pg) -> games
    for r in clean:
        pg = patch_group.get(r["patch"], "other")
        for side, blist in (("blue", r["blue_bans"]),
                            ("red", r["red_bans"])):
            exposure[(r["game_number"], side, pg)] += 1
            if len(blist) == 5:
                complete_bans[(r["game_number"], side, pg)] += 1
    # (champ, gn, side, patch_group) -> [pick_n, pick_wins, ban_n, games]
    cells: dict = defaultdict(lambda: [0, 0, 0, 0])
    trend: dict = defaultdict(lambda: [0, 0, 0])  # (champ, pg) -> [pick, ban, games]
    for r in clean:
        pg = patch_group.get(r["patch"], "other")
        for side, tid, plist, blist, won in (
                ("blue", r["blue_team_id"], r["blue_picks"], r["blue_bans"], r["blue_won"]),
                ("red", r["red_team_id"], r["red_picks"], r["red_bans"], not r["blue_won"])):
            for c in plist:
                cell = cells[(c, r["game_number"], side, pg)]
                cell[0] += 1
                cell[3] += 1
                if won:
                    cell[1] += 1
                trend[(c, pg)][0] += 1
                trend[(c, pg)][2] += 1
            for c in blist:
                cell = cells[(c, r["game_number"], side, pg)]
                cell[2] += 1
                cell[3] += 1
                trend[(c, pg)][1] += 1
                trend[(c, pg)][2] += 1
    rates = [{
        "champion": uuid_of(c), "game": gn, "side": side, "patch": pg,
        "pick_n": v[0], "pick_wins": v[1], "ban_n": v[2], "games": v[3],
        "exposure_games": exposure[(gn, side, pg)],
        "complete_ban_games": complete_bans[(gn, side, pg)],
    } for (c, gn, side, pg), v in sorted(cells.items())]
    patch_group_games = {pg: sum(1 for r in clean
                                 if patch_group.get(r["patch"], "other") == pg)
                         for pg in groups}
    trend_rows = [{
        "champion": uuid_of(c), "patch": pg,
        "pick_n": v[0], "ban_n": v[1], "games": v[2],
        "exposure_games": patch_group_games[pg],
    } for (c, pg), v in sorted(trend.items())]
    return {"patch_groups": groups,
            "patch_group_games": patch_group_games,
            "rates": rates, "patch_trend": trend_rows}


# ---------------------------------------------------------------------------
# fearless_pool.json
# ---------------------------------------------------------------------------


def build_fearless_pool(rows, champ_index) -> dict:
    clean = [r for r in rows if r["clean"]]
    by_series: dict[str, list[dict]] = defaultdict(list)
    for r in clean:
        by_series[r["series_id"]].append(r)
    locked_before: dict = defaultdict(list)  # (team, gn) -> [locked counts]
    most_locked: dict = defaultdict(Counter)  # (team, gn) -> champ -> n
    transitions: dict = defaultdict(Counter)  # team -> (g1_champ, g2_champ) -> n
    transitions_denom: dict = defaultdict(Counter)  # team -> g1_champ -> n series
    global_trans: Counter = Counter()
    global_denom: Counter = Counter()
    pool_shrink: dict[int, list[int]] = defaultdict(list)  # gn -> locked counts
    for sid, games in by_series.items():
        games.sort(key=lambda r: r["game_number"])
        locked: set[str] = set()
        for r in games:
            gn = r["game_number"]
            for tid in (r["blue_team_id"], r["red_team_id"]):
                locked_before[(tid, gn)].append(len(locked))
                for c in locked:
                    most_locked[(tid, gn)][c] += 1
            pool_shrink[gn].append(len(locked))
            # Transitions: Game 1 picks -> this team's Game 2 picks.
            if gn == 2:
                g1_locked = set(locked)
                for tid, plist in ((r["blue_team_id"], r["blue_picks"]),
                                   (r["red_team_id"], r["red_picks"])):
                    for x in g1_locked:
                        transitions_denom[tid][x] += 1
                        global_denom[x] += 1
                        for c in plist:
                            transitions[tid][(x, c)] += 1
                            global_trans[(x, c)] += 1
            locked |= set(r["blue_picks"]) | set(r["red_picks"])
    teams_out: dict[str, dict] = {}
    all_teams = {tid for (tid, _gn) in locked_before}
    for tid in sorted(all_teams):
        by_game = {}
        for gn in sorted({g for (t, g) in locked_before if t == tid}):
            counts = locked_before[(tid, gn)]
            by_game[str(gn)] = {
                "games": len(counts),
                "avg_locked": round(sum(counts) / len(counts), 1),
                "avg_pool_left": round(
                    len(champ_index) - sum(counts) / len(counts), 1),
                # Deterministic tiebreak by champion index: Counter
                # insertion order here follows set iteration (hash
                # order), so most_common() would pick different tied
                # champions on different runs.
                "most_locked": [[champ_index[c], n] for c, n in
                                sorted(most_locked[(tid, gn)].items(),
                                       key=lambda kv: (-kv[1],
                                                       champ_index[kv[0]]))[:5]],
            }
        trans = []
        for (x, c), n in sorted(
                transitions[tid].items(),
                key=lambda kv: (-kv[1], champ_index[kv[0][0]],
                                champ_index[kv[0][1]]))[:10]:
            denom = transitions_denom[tid][x]
            trans.append([champ_index[x], champ_index[c], n,
                          round(n / denom, 3) if denom else 0.0])
        teams_out[tid] = {"by_game": by_game, "transitions": trans}
    global_top = [[champ_index[x], champ_index[c], n,
                   round(n / global_denom[x], 3) if global_denom[x] else 0.0]
                  for (x, c), n in sorted(
                      global_trans.items(),
                      key=lambda kv: (-kv[1], champ_index[kv[0][0]],
                                      champ_index[kv[0][1]]))[:20]]
    return {
        "teams": teams_out,
        "global_transitions": global_top,
        "pool_shrink": {str(gn): {
            "games": len(v),
            "avg_locked_before_game": round(sum(v) / len(v), 1)}
            for gn, v in sorted(pool_shrink.items())},
        "note": "Locked means picked by either team in an earlier game of "
                "the same series. Bans never lock a champion.",
    }


# ---------------------------------------------------------------------------
# model.json / model_rows.json
# ---------------------------------------------------------------------------


def build_model(rows, champ_index, champ_uuid) -> tuple[dict, dict, dict]:
    """Train the symmetric logistic model and return (model, rows, stats).

    The model form matches ``docs/js/fearless.js`` exactly, so the demo
    reproduces the trained model instead of a lookalike:

        logit = blue_side
              + sum(champion_contrib[c] for c in blue picks)
              - sum(champion_contrib[c] for c in red picks)
              + team_strength * (blue win-rate strength - red win-rate
                strength)

    Contract: ``champion_contrib`` is keyed by GRID character id (UUID),
    the same key space the browser draft steps carry and the other
    aggregates use. Keying by champion name silently zeroes every
    contribution in the browser (``contrib[uuid]`` misses), so the
    displayed win rate would never move with the draft.
    ``top_positive_champions`` / ``top_negative_champions`` stay
    human-readable ``[name, weight]`` pairs; they are display labels,
    not looked up by the engine.

    Patch is deliberately not a feature: the live model has no patch
    input. Draft-slot order is preserved in ``model_rows`` for
    reproducibility, but weights are shared per champion: with 1,695
    rows, slot-specific weights would overfit badly.
    """
    clean = [r for r in rows if r["clean"] and r["blue_won"] is not None
             and len(r["blue_picks"]) == 5 and len(r["red_picks"]) == 5]
    clean.sort(key=lambda r: r["started_at"])
    n_champ = len(champ_index)
    strength_feat = n_champ  # last feature index
    n_feat = n_champ + 1

    # Chronological pre-game win-rate strength (no leakage).
    strength_rows = [{
        "game_id": r["game_id"],
        "blue_team_id": r["blue_team_id"],
        "red_team_id": r["red_team_id"],
        "blue_won": r["blue_won"],
    } for r in clean]
    strength_diff = compute_winrate_strength(strength_rows)

    def features(r: dict) -> dict[int, float]:
        x: dict[int, float] = {}
        for c in r["blue_picks"]:
            x[champ_index[c]] = x.get(champ_index[c], 0.0) + 1.0
        for c in r["red_picks"]:
            x[champ_index[c]] = x.get(champ_index[c], 0.0) - 1.0
        x[strength_feat] = strength_diff[r["game_id"]]
        return x

    train, test = [], []
    for r in clean:
        item = (features(r), 1 if r["blue_won"] else 0,
                {"game_id": r["game_id"], "started_at": r["started_at"]})
        (train if r["started_at"] < SPLIT_DATE else test).append(item)
    served_metadata = {
        "note": "Retrospective replay with full-season team strength: "
                "same model and test games, with end-of-data win rates "
                "instead of pre-game win rates. Future game results can "
                "contribute to those team strengths.",
    }
    validate_evaluation_split([meta for _, _, meta in train],
                              [meta for _, _, meta in test],
                              SPLIT_DATE, served_metadata)
    from .model import LogisticModel
    model = LogisticModel(n_features=n_feat, l2=MODEL_L2, lr=0.5, epochs=600)
    train_info = model.fit([(x, y) for x, y, _ in train])
    train_metrics = evaluate(model, train)
    test_metrics = evaluate(model, test)

    # Served-pipeline validation (Junie pipeline review #4/#5). The
    # browser serves team strength as full-season (as-of end of data,
    # 13 Oct 2026) win rates with the same <3-games minimum as training,
    # while training used pre-game strengths. Replaying the exact served
    # formula on the time-held-out test set gives the accuracy the board
    # actually shows, plus the probability shift vs trained features.
    # Measured on the 8 Dec 2026 analysis: mean shift 3.9 points on test
    # rows, 108/442 rows over 5 points, max 33.5 points, so the old
    # METHODOLOGY wording "slightly more confident" understated it.
    served_wins: Counter = Counter()
    served_games: Counter = Counter()
    for r in clean:
        served_games[r["blue_team_id"]] += 1
        served_games[r["red_team_id"]] += 1
        if r["blue_won"]:
            served_wins[r["blue_team_id"]] += 1
        else:
            served_wins[r["red_team_id"]] += 1

    def served_strength(team: str) -> float:
        n = served_games.get(team, 0)
        if n < 3:
            return 0.0
        return served_wins.get(team, 0) / n - 0.5

    served_rows = []
    shifts: list[float] = []
    by_game_id = {r["game_id"]: r for r in clean}
    for x, y, meta in test:
        row = by_game_id[meta["game_id"]]
        xs = dict(x)
        xs[strength_feat] = (served_strength(row["blue_team_id"])
                             - served_strength(row["red_team_id"]))
        served_rows.append((xs, y, meta))
        shifts.append(abs(model.predict_proba(xs) - model.predict_proba(x)))
    served_metrics = evaluate(model, served_rows)
    served_cal_err = max(abs(d["observed"] - d["mean_predicted"])
                         for d in served_metrics["calibration_deciles"])
    served_validation = {
        "accuracy": served_metrics["accuracy"],
        "log_loss": served_metrics["log_loss"],
        "brier": served_metrics["brier"],
        "n_test": len(test),
        "mean_abs_prob_shift_vs_trained": round(
            sum(shifts) / len(shifts), 4) if shifts else 0.0,
        "rows_shifted_over_5pts": sum(1 for s in shifts if s > 0.05),
        "max_prob_shift": round(max(shifts), 4) if shifts else 0.0,
        "max_calibration_error": round(served_cal_err, 3),
        **served_metadata,
    }

    contrib = {champ_uuid[name]: round(model.weights[champ_index[name]], 3)
               for name in champ_index}
    top_pos = sorted(
        ((name, round(model.weights[champ_index[name]], 3))
         for name in champ_index), key=lambda kv: -kv[1])[:10]
    top_neg = sorted(
        ((name, round(model.weights[champ_index[name]], 3))
         for name in champ_index), key=lambda kv: kv[1])[:10]
    calibration = [{
        "decile": d["decile"], "predicted": d["mean_predicted"],
        "observed": d["observed"], "n": d["n"],
        "wilson_lo": d["wilson_lo"], "wilson_hi": d["wilson_hi"],
    } for d in test_metrics["calibration_deciles"]]
    max_cal_err = max(abs(d["observed"] - d["mean_predicted"])
                      for d in test_metrics["calibration_deciles"])
    model_json = {
        # Browser contract (docs/js/fearless.js predictWinRate): the
        # constant term is the blue-side edge, stored as blue_side;
        # intercept is kept at 0 so the browser formula reproduces
        # training exactly.
        "intercept": 0,
        "blue_side": round(model.bias, 3),
        "champion_contrib": contrib,
        "team_strength": round(model.weights[strength_feat], 3),
        "validation": {
            "method": "time-based split: train on games started before "
                      "2026-01-01 (patch 15.x), test on games from 2026 "
                      "onward (patch 16.x)",
            "n_train": len(train),
            "n_test": len(test),
            "accuracy": test_metrics["accuracy"],
            "log_loss": test_metrics["log_loss"],
            "brier": test_metrics["brier"],
            "baseline_accuracy_blue_only":
                test_metrics["baseline_blue_win_rate"],
            "calibration": calibration,
            "interval_95": round(max_cal_err, 3),
            # Accuracy of the exact served pipeline (full-season team
            # strengths), not just the trained-feature pipeline above.
            "served": served_validation,
        },
        "framing": "Decision support, not a fortune teller. The model "
                   "estimates how draft composition and prior team "
                   "strength relate to the blue-side win probability in "
                   "past pro games. It does not predict any single game.",
        "features": {
            "champion_contrib": n_champ,
            "team_strength": 1,
            "total_features": n_feat,
            "strength_definition": "pre-game centred win rate "
                "(wins/games - 0.5), 0.0 when a team has fewer than 3 "
                "prior games; the demo serves the same definition with "
                "full-season win rates as of the end of the data "
                "(13 Oct 2026), with the same <3-games minimum, so a "
                "live draft is scored with strengths as of today, not "
                "with future games. Replaying the exact served formula "
                "on the test set gives the served accuracy in "
                "validation.served.",
            "note": "One shared weight per champion (+1 blue pick, -1 "
                    "red pick). Patch is not a feature: the live model "
                    "has no patch input.",
        },
        "split": {"train": "games started before 2026-01-01 (patch 15.x)",
                  "test": "games started on/after 2026-01-01 (patch 16.x)",
                  "n_train": len(train), "n_test": len(test)},
        "regularisation": {"l2": MODEL_L2, "lr": 0.5, "epochs": 600,
                           "l2_selection": "inner time split of the 2025 "
                           "train set (fit to patch 15.11, validate "
                           "15.14-15.18); best validation log-loss"},
        "metrics": {"train": train_metrics, "test": test_metrics,
                    "train_log_loss_final": round(train_info["train_log_loss"], 4)},
        "top_positive_champions": [[n, w] for n, w in top_pos],
        "top_negative_champions": [[n, w] for n, w in top_neg],
    }
    model_rows = {
        "columns": ["game_id", "patch", "game_number", "blue_team_id",
                    "red_team_id", "blue_picks", "red_picks",
                    "blue_won", "strength_diff"],
        "champions": [name for name, _ in sorted(
            champ_index.items(), key=lambda kv: kv[1])],
        "rows": [[
            r["game_id"], r["patch"], r["game_number"],
            r["blue_team_id"], r["red_team_id"],
            [champ_index[c] for c in r["blue_picks"]],
            [champ_index[c] for c in r["red_picks"]],
            1 if r["blue_won"] else 0,
            round(strength_diff[r["game_id"]], 3),
        ] for r in clean]}
    return model_json, model_rows, {
        "n_rows": len(clean), "n_train": len(train), "n_test": len(test),
        "train_metrics": train_metrics, "test_metrics": test_metrics,
        "served_metrics": served_metrics,
        "served_validation": served_validation}


# ---------------------------------------------------------------------------
# jungle_routes.json
# ---------------------------------------------------------------------------


def _start_side(route: dict[int, tuple[int, int]]) -> str:
    """Top-side or bot-side start from the median 15-90 s position.

    The 30-60 s window alone is often empty (event-driven sampling has
    gaps), so the window is 15-90 s; when even that is empty, the
    earliest available waypoint is used. Only a route with no usable
    early point at all reports "unknown".
    """
    pts = [p for b, p in sorted(route.items()) if 3 <= b <= 18]
    if not pts:
        first = sorted(route.items())[:3]
        pts = [p for _b, p in first]
    if not pts:
        return "unknown"
    mx = statistics.median([p[0] for p in pts])
    my = statistics.median([p[1] for p in pts])
    return "top" if my > mx else "bot"


def _region_fractions(route: dict[int, tuple[int, int]]
                      ) -> tuple[float, float, float]:
    """Share of samples on each lane over 15-210 s (normalised 0-1000 grid).

    Top lane runs along the top edge (y > 800) and the upper parts of
    both side edges; bot lane along the bottom edge (y < 200) and the
    lower parts of both side edges; mid lane is the main diagonal
    (|x - y| < 80). The first 15 s are excluded: both teams spawn at
    their base corners, which sit inside a lane region. A jungler roams
    the quadrants between lanes, so all three fractions stay low; a
    laner flexing a jungle champion sits on one lane most of the time.
    """
    pts = [p for b, p in route.items() if 3 <= b <= 42]
    if not pts:
        return (1.0, 1.0, 1.0)
    top = mid = bot = 0
    for x, y in pts:
        if y > 800 or (x < 150 and y > 400) or (x > 850 and y > 400):
            top += 1
        if abs(x - y) < 80:
            mid += 1
        if y < 200 or (x < 150 and y < 600) or (x > 850 and y < 600):
            bot += 1
    n = len(pts)
    return (top / n, mid / n, bot / n)


def _resolve_jungler(team_players: dict[str, tuple[str, str]],
                     waypoints: dict[str, dict[int, tuple[int, int]]]
                     ) -> str | None:
    """Pick the jungler among a team's jungle-role champions.

    A team can field two jungle-role champions (Rell support + Skarner
    jungle, Gragas top + Xin Zhao jungle, Taliyah mid + Viego jungle).
    Resolution is by elimination, using 15-210 s positions:

    1. Drop any candidate who sits on one lane for most of the window
       (any lane fraction above 0.6): that is a laner flexing a jungle
       champion, not the jungler.
    2. If one candidate is left, it is the jungler.
    3. Otherwise use distance from the team's ADC (a support hugs the
       ADC in lane, a jungler does not); if the two best are within 25%
       of each other the game is left unresolved (skipped and counted)
       rather than guessed.
    """
    cands = [pid for pid, (_n, c) in team_players.items()
             if (role_of(c) == "jungle" or c in JUNGLE_FLEX)
             and pid in waypoints and len(waypoints[pid]) >= 3]
    if len(cands) == 1:
        return cands[0]
    if not cands:
        return None
    roamers = [pid for pid in cands
               if max(_region_fractions(waypoints[pid])) <= 0.6]
    pool = roamers if roamers else cands
    if len(pool) == 1:
        return pool[0]
    adc = [pid for pid, (_n, c) in team_players.items()
           if role_of(c) == "adc" and pid in waypoints]
    if not adc:
        return None
    adc_wp = waypoints[adc[0]]
    scored = []
    for pid in pool:
        dists = []
        for b, (x, y) in waypoints[pid].items():
            if 3 <= b <= 42 and b in adc_wp:
                ax, ay = adc_wp[b]
                dists.append(math.hypot(x - ax, y - ay))
        scored.append((statistics.median(dists) if dists else 0.0, pid))
    scored.sort(reverse=True)
    if len(scored) < 2:
        return scored[0][1] if scored else None
    best_d, best_pid = scored[0]
    second_d = scored[1][0]
    if second_d > 0 and (best_d - second_d) / best_d < 0.25:
        return None  # too close to call: skip rather than guess
    return best_pid


def build_jungle_routes(rows, teams_csv) -> dict:
    clean = [r for r in rows if r["clean"]]
    team_name = {row["team_id"]: row["name"] for row in teams_csv
                 if row.get("title") == "lol"}
    # Per-team archetype buckets: (team, side, start) -> list of routes.
    archetypes: dict = defaultdict(list)
    games_with_jungler = 0
    games_total = 0
    games_unresolved = 0
    c9_traces = []
    for r in clean:
        games_total += 1
        for tid, side in ((r["blue_team_id"], "blue"),
                          (r["red_team_id"], "red")):
            players = r["roster_players"].get(tid, {})
            waypoints = r["jungle_waypoints"].get(tid, {})
            jid = _resolve_jungler(players, waypoints)
            if jid is None:
                games_unresolved += 1
                continue
            route = waypoints[jid]
            if len(route) < 6:
                games_unresolved += 1
                continue
            games_with_jungler += 1
            start = _start_side(route)
            archetypes[(tid, side, start)].append(route)
            if tid == C9_TEAM_ID and len(route) >= 10:
                opp = r["red_team_id"] if side == "blue" else r["blue_team_id"]
                player, champ = players.get(jid, ("", ""))
                c9_traces.append({
                    "game_id": r["game_id"],
                    "game_number": r["game_number"],
                    "patch": r["patch"],
                    "opponent": team_name.get(opp, opp),
                    "side": side,
                    "player": player,
                    "champion": champ,
                    "waypoints": [[b * 5, x, y]
                                  for b, (x, y) in sorted(route.items())],
                })
    teams_out: dict[str, list] = {}
    for (tid, side, start), routes in sorted(archetypes.items()):
        # Median waypoint per 10 s bin across the archetype's routes.
        bins: dict[int, list[tuple[int, int]]] = defaultdict(list)
        for route in routes:
            for b, (x, y) in route.items():
                bins[b // 2].append((x, y))
        waypoints = []
        for b in sorted(bins):
            pts = bins[b]
            if len(pts) < 2:
                continue
            waypoints.append([b * 10,
                              round(statistics.median([p[0] for p in pts])),
                              round(statistics.median([p[1] for p in pts]))])
        if not waypoints:
            continue
        teams_out.setdefault(tid, []).append({
            "name": f"{side.capitalize()}, {start} start",
            "side": side, "start": start, "games": len(routes),
            "waypoints": waypoints})
    return {
        "archetypes": teams_out,
        "traces": c9_traces,
        "c9_traces": c9_traces,
        "coverage": {
            "games": games_total,
            "team_games_with_jungler_route": games_with_jungler,
            "team_games_unresolved": games_unresolved,
            "c9_traces": len(c9_traces),
            "note": "Waypoints are 5 s samples from event-driven "
                    "snapshots (0-210 s), normalised 0-1000. Archetype "
                    "waypoints are per-10 s medians across games. The "
                    "jungler is resolved per game by elimination: a "
                    "candidate sitting on one lane for most of 15-210 s "
                    "is a laner flexing a jungle champion; remaining "
                    "ties are broken by distance from the team ADC.",
        },
    }


# ---------------------------------------------------------------------------
# objectives.json
# ---------------------------------------------------------------------------


def build_objectives(rows, teams_csv) -> dict:
    clean = [r for r in rows if r["clean"]]
    team_name = {row["team_id"]: row["name"] for row in teams_csv
                 if row.get("title") == "lol"}
    first_times: dict = defaultdict(list)  # (tid, gn, kind) -> [seconds]
    first_secure: dict = defaultdict(lambda: [0, 0])
    c9_timelines = []
    for r in clean:
        per_team: dict[str, dict[str, int]] = defaultdict(dict)
        for t, tid, kind in r["objectives"]:
            if kind not in per_team[tid]:
                per_team[tid][kind] = t
        for tid in (r["blue_team_id"], r["red_team_id"]):
            for kind in ("dragon", "herald", "grub", "baron"):
                if kind in per_team[tid]:
                    first_times[(tid, r["game_number"], kind)].append(
                        per_team[tid][kind])
        # First-secure rates: who took each objective first in this game.
        for kind in ("dragon", "herald", "grub", "baron"):
            holders = [(tid, per_team[tid][kind]) for tid in per_team
                       if kind in per_team[tid]]
            if not holders:
                continue
            first_tid, _ = min(holders, key=lambda kv: kv[1])
            for tid in (r["blue_team_id"], r["red_team_id"]):
                cell = first_secure[(tid, r["game_number"], kind)]
                cell[1] += 1
                if tid == first_tid:
                    cell[0] += 1
        if C9_TEAM_ID in (r["blue_team_id"], r["red_team_id"]):
            opp = (r["red_team_id"] if r["blue_team_id"] == C9_TEAM_ID
                   else r["blue_team_id"])
            events = [[t, "C9" if tid == C9_TEAM_ID else "OPP", kind]
                      for t, tid, kind in sorted(r["objectives"])]
            c9_timelines.append({
                "game_id": r["game_id"],
                "game_number": r["game_number"],
                "patch": r["patch"],
                "opponent": team_name.get(opp, opp),
                "result": ("W" if (r["blue_won"] and r["blue_team_id"] == C9_TEAM_ID)
                           or (r["blue_won"] is False
                               and r["red_team_id"] == C9_TEAM_ID) else "L"),
                "events": events,
            })
    # Flat per-(team, game) cells in the exact field names the demo
    # loader reads (docs/js/data.js objectivesFor): first drake/herald/
    # grub/baron medians in seconds plus secure rates. "Dragon" is
    # spelled "drake" here to match the loader.
    prefix = {"dragon": "drake", "herald": "herald", "grub": "grub",
              "baron": "baron"}
    teams_out: dict[str, dict] = {}
    for (tid, gn, kind), times in first_times.items():
        cell = teams_out.setdefault(tid, {"by_game": {}})["by_game"].setdefault(
            str(gn), {})
        q = _quartiles(times)
        p = prefix[kind]
        cell[f"first_{p}_median_s"] = q["median"]
        cell[f"first_{p}_p25_s"] = q["p25"]
        cell[f"first_{p}_p75_s"] = q["p75"]
    # Attach games counts + secure rates.
    by_game_counts: Counter = Counter()
    for r in clean:
        by_game_counts[(r["blue_team_id"], r["game_number"])] += 1
        by_game_counts[(r["red_team_id"], r["game_number"])] += 1
    for tid, entry in teams_out.items():
        for gn, cell in entry["by_game"].items():
            cell["games"] = by_game_counts.get((tid, int(gn)), 0)
            for kind in ("dragon", "herald", "grub", "baron"):
                got, total = first_secure.get((tid, int(gn), kind), [0, 0])
                p = prefix[kind]
                cell[f"{p}_secure_rate"] = (
                    round(got / total, 3) if total else None)
                cell[f"{p}_secure_n"] = total
    return {"teams": teams_out, "c9_timeline": c9_timelines,
            "note": "Times are game-clock seconds from the last snapshot "
                    "before each objective event (approximate within a few "
                    "seconds). Drake subtype is not present in the events, "
                    "so all elemental drakes are grouped as dragon."}


# ---------------------------------------------------------------------------
# how_to_win.json (WITHIN-Fearless only)
# ---------------------------------------------------------------------------


def build_how_to_win(rows, team_names) -> dict:
    """Precomputed How to Win cards, as one flat array (loader contract).

    Each card: {opponent_team_id, game, title, body, n, rate,
    delta_winrate, interval: [lo, hi], evidence}. ``n`` is the total
    games in scope, ``rate`` the win rate in the named situation,
    ``delta_winrate`` the shift vs the comparison situation, and
    ``interval`` the Wilson 95 percent interval on ``rate``.
    """
    clean = [r for r in rows if r["clean"]]
    by_series: dict[str, list[dict]] = defaultdict(list)
    for r in clean:
        by_series[r["series_id"]].append(r)
    # Opponent Game-1 comfort picks (their most picked Game-1 champions).
    g1_picks: dict[str, Counter] = defaultdict(Counter)
    for r in clean:
        if r["game_number"] != 1:
            continue
        for c in r["blue_picks"]:
            g1_picks[r["blue_team_id"]][c] += 1
        for c in r["red_picks"]:
            g1_picks[r["red_team_id"]][c] += 1
    # Per (team, gn>=2): win rate when each G1 comfort pick was locked
    # (picked by either team in Game 1, so unavailable later) vs not.
    deny_stats: dict = defaultdict(lambda: defaultdict(lambda: [0, 0, 0, 0]))
    gn_stats: dict = defaultdict(lambda: [0, 0])  # (team, gn) -> [wins, games]
    for sid, games in by_series.items():
        games.sort(key=lambda r: r["game_number"])
        if len(games) < 2:
            continue
        g1 = games[0]
        locked = set(g1["blue_picks"]) | set(g1["red_picks"])
        # Game-number win rates cover ALL games (including Game 1, which
        # is the comparison baseline); deny stats only cover later games.
        for r in games:
            for tid, won in ((r["blue_team_id"], r["blue_won"]),
                             (r["red_team_id"], not r["blue_won"])):
                gn_stats[(tid, r["game_number"])][1] += 1
                if won:
                    gn_stats[(tid, r["game_number"])][0] += 1
        for r in games[1:]:
            for tid, won in ((r["blue_team_id"], r["blue_won"]),
                             (r["red_team_id"], not r["blue_won"])):
                for champ in g1_picks[tid].most_common(5):
                    c = champ[0]
                    cell = deny_stats[(tid, r["game_number"])][c]
                    if c in locked:
                        cell[0] += 1  # games where denied
                        if won:
                            cell[1] += 1
                    else:
                        cell[2] += 1  # games where available
                        if won:
                            cell[3] += 1
    cards_out = []
    for (tid, gn), champ_cells in sorted(deny_stats.items()):
        cards = []
        for champ, (n_den, w_den, n_av, w_av) in champ_cells.items():
            if n_den < 5 or n_av < 5:
                continue
            rate_den = w_den / n_den
            rate_av = w_av / n_av
            lo, hi = wilson_interval(w_den, n_den)
            cards.append({
                "opponent_team_id": tid, "game": gn,
                "type": "deny",
                "champion": champ,
                # The recommendation follows the sign of the shift:
                # denying only helps when the opponent win rate is
                # lower with the champion locked than left open.
                "title": (f"Deny {champ} in Game 1" if rate_den < rate_av
                          else f"Do not deny {champ} in Game 1"
                          if rate_den > rate_av
                          else f"No clear deny signal on {champ}"),
                "body": f"{team_names.get(tid, tid)} picked {champ} in "
                        f"{g1_picks[tid][champ]} Game 1s. When {champ} "
                        f"was already picked in Game 1 (locked for the "
                        f"rest of the series), their Game {gn} win rate "
                        f"was {rate_den:.0%} ({w_den}/{n_den}) vs "
                        f"{rate_av:.0%} ({w_av}/{n_av}) when it stayed open.",
                "n": n_den + n_av, "rate": round(rate_den, 3),
                "delta_winrate": round(rate_den - rate_av, 3),
                "interval": [round(lo, 3), round(hi, 3)],
                "evidence": {"n_denied": n_den, "wins_denied": w_den,
                             "n_available": n_av,
                             "wins_available": w_av,
                             "rate_available": round(rate_av, 3)},
            })
        # Game-number card: this team's win rate in this game number.
        wins, games_n = gn_stats[(tid, gn)]
        g1_wins, g1_games = gn_stats.get((tid, 1), [0, 0])
        if games_n >= 5 and g1_games >= 5:
            rate = wins / games_n
            rate1 = g1_wins / g1_games
            lo, hi = wilson_interval(wins, games_n)
            cards.append({
                "opponent_team_id": tid, "game": gn,
                "type": "game_number",
                "champion": None,
                "title": f"Game {gn} vs Game 1",
                "body": f"Their Game {gn} win rate is {rate:.0%} "
                        f"({wins}/{games_n}) vs {rate1:.0%} in Game 1 "
                        f"({g1_wins}/{g1_games}). Within-Fearless only: "
                        f"there is no standard-draft control group in "
                        f"this dataset.",
                "n": games_n, "rate": round(rate, 3),
                "delta_winrate": round(rate - rate1, 3),
                "interval": [round(lo, 3), round(hi, 3)],
                "evidence": {"wins": wins, "game1_rate": round(rate1, 3),
                             "game1_n": g1_games},
            })
        cards.sort(key=lambda c: -abs(c.get("delta_winrate", 0)))
        cards_out.extend(cards[:5])
    cards_out.sort(key=lambda c: -abs(c["delta_winrate"]))
    return {"cards": cards_out,
            "note": "All effects are WITHIN-Fearless (Game 1 vs later "
                    "games, denied vs available comfort picks). The dataset "
                    "contains no standard-draft games, so no Fearless-vs-"
                    "standard comparison is possible."}


# ---------------------------------------------------------------------------
# series_index.json
# ---------------------------------------------------------------------------


def build_series_index(rows, series_rows, games_csv) -> dict:
    series_event = {r["series_id"]: r for r in series_rows}
    by_series: dict[str, list[dict]] = defaultdict(list)
    for r in rows:
        by_series[r["series_id"]].append(r)
    patch_of_game = {g["game_id"]: g.get("patch") for g in games_csv}
    index = []
    for sid, srow in series_event.items():
        games = sorted(by_series.get(sid, []), key=lambda r: r["game_number"])
        if not games:
            continue
        patches = Counter(patch_of_game.get(g["game_id"]) for g in games
                          if patch_of_game.get(g["game_id"]))
        index.append({
            "series_id": sid,
            "tournament": srow["event"],
            "stage": srow["stage"],
            "date": srow["scheduled_start"][:10],
            "teams": srow["teams"],
            "games": len(games),
            "patch": patches.most_common(1)[0][0] if patches else None,
            "quarantined": is_quarantined(sid),
        })
    index.sort(key=lambda s: s["date"])
    # Highlights: C9 series that went the distance + C9 vs TL series.
    c9_series = [s for s in index if "Cloud9" in s["teams"]
                 or "C9" in s["teams"]]
    highlights = [s["series_id"] for s in index
                  if s["games"] >= 5
                  and ("Cloud9" in s["teams"] or "C9" in s["teams"])]
    for s in index:
        if "Team Liquid" in s["teams"] and ("Cloud9" in s["teams"]
                                            or "C9" in s["teams"]):
            if s["series_id"] not in highlights:
                highlights.append(s["series_id"])
    # demo_highlight: prefer a Cloud9 vs Team Liquid series that went to
    # 5 games, else any 5-game Cloud9 series, else the first highlight.
    demo_highlight = None
    for sid in highlights:
        s = next((x for x in index if x["series_id"] == sid), None)
        if s and s["games"] >= 5 and "Team Liquid" in s["teams"]:
            demo_highlight = sid
            break
    if demo_highlight is None and highlights:
        demo_highlight = highlights[0]
    return {"series": index, "highlights": highlights,
            "demo_highlight": demo_highlight,
            "c9_series_count": len(c9_series)}
