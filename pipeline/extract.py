"""Per-series streaming extraction.

One pass over a series `.zst` file collects, keyed by ``game_id`` (never
by game number alone: series 2885343 has a phantom second Game 1, see
DATA_SPEC §5.2):

* the FINAL draft snapshot per game (last ``seriesState`` carrying
  non-empty ``draftActions`` for that game id; draft deltas are counted
  only for cross-validation, never used to rebuild a draft),
* the winner per game from ``team-won-game`` (authoritative; cross-checked
  against ``games.csv`` by the caller),
* objective events (dragon / herald / grub / baron / elder / atakhan /
  scuttler) with the game clock at event time,
* jungler waypoints from player-actor event positions in the first 210
  game seconds, downsampled to one point per 5 s bucket. (Series-state
  snapshots are too sparse for this: only ``includesFullState`` events
  carry player positions. Actor positions ride on nearly every event,
  and the game clock is tracked from the snapshot on the latest event.)
* feed-session ids, feed-start presence, and the final validation event.

Per-series failures are recorded on the returned record, never raised:
the pipeline logs them, keeps going, and exits non-zero at the end when
any series failed (see build.py).
"""

from __future__ import annotations

import math
from dataclasses import dataclass, field

from .gridio import coords_finite, normalise_xy, stream_jsonl_zst
from .roles import JUNGLE_FLEX, role_of

# Objective event types we record (player-completed-*). Drake subtype
# (Infernal/Ocean/...) is NOT present in these events, so all elemental
# drakes are recorded as "dragon".
OBJECTIVE_TYPES = {
    "player-completed-slayDragon": "dragon",
    "player-completed-slayElderDragon": "elder",
    "player-completed-slayBaron": "baron",
    "player-completed-slayRiftHerald": "herald",
    "player-completed-slayVoidGrub": "grub",
    "player-completed-slayThornboundAtakhan": "atakhan_thornbound",
    "player-completed-slayVoraciousAtakhan": "atakhan_voracious",
    "player-completed-slayRuinousAtakhan": "atakhan_ruinous",
    "player-completed-slayRiftScuttlerTop": "scuttler_top",
    "player-completed-slayRiftScuttlerBot": "scuttler_bot",
}

JUNGLE_WINDOW_SECONDS = 210
JUNGLE_BUCKET_SECONDS = 5


@dataclass
class DraftAction:
    seq: int
    kind: str  # "pick" | "ban"
    team_id: str
    champion: str


@dataclass
class GameExtract:
    game_id: str
    draft: list[DraftAction] = field(default_factory=list)
    winner_team_id: str | None = None
    objectives: list[tuple[int, str, str]] = field(default_factory=list)
    # team_id -> player_id -> {5s bucket -> (x, y) normalised 0-1000}
    # Waypoints are stored PER PLAYER: a team can field two
    # jungle-role champions (e.g. Rell support + Skarner jungle), and
    # the jungler is resolved later (ADC-distance rule, aggregate.py).
    jungle_waypoints: dict[str, dict[str, dict[int, tuple[int, int]]]] = (
        field(default_factory=dict))
    # team_id -> player_id -> (player name, champion), roster-resolved.
    roster_players: dict[str, dict[str, tuple[str, str]]] = field(
        default_factory=dict)


@dataclass
class SeriesExtract:
    series_id: str
    batches: int = 0
    events: int = 0
    feed_ids: set[str] = field(default_factory=set)
    has_feed_start: bool = False
    final_validation: str = "none"  # "validated" | "invalidated" | "none"
    games: dict[str, GameExtract] = field(default_factory=dict)
    delta_picks: int = 0
    delta_bans: int = 0
    delta_pick_reverts: int = 0
    delta_ban_reverts: int = 0
    started_games: int = 0
    errors: list[str] = field(default_factory=list)


def _game_of_snapshot(games: list[dict]) -> dict | None:
    """The active game in a snapshot: started, not finished, highest seq."""
    active = None
    for g in games or []:
        if g.get("started") and not g.get("finished"):
            if active is None or (g.get("sequenceNumber") or 0) > (
                    active.get("sequenceNumber") or 0):
                active = g
    if active is not None:
        return active
    # No active game (e.g. series-end snapshot): fall back to the last game.
    return games[-1] if games else None


def extract_series(path: str, series_id: str,
                   roster: dict[tuple[str, str], str] | None = None) -> SeriesExtract:
    """Stream one series file and return everything the aggregates need.

    ``roster`` maps (game_id, player_id) -> champion name (active rows
    of ``meta/rosters.csv``); it identifies the jungler for waypoint
    sampling, since events carry player ids but no champion.
    """
    rec = SeriesExtract(series_id=series_id)
    roster = roster or {}
    clock_by_game: dict[str, float] = {}
    current_game_id: str | None = None

    def game_rec(game_id: str) -> GameExtract:
        return rec.games.setdefault(game_id, GameExtract(game_id=game_id))

    for batch in stream_jsonl_zst(path):
        rec.batches += 1
        for ev in batch.get("events", []):
            rec.events += 1
            etype = ev.get("type", "")
            ss = ev.get("seriesState")

            # --- snapshots: clock + draft + jungler waypoints -----------
            if isinstance(ss, dict):
                for g in ss.get("games") or []:
                    gid = g.get("id")
                    if not gid:
                        continue
                    clock = (g.get("clock") or {}).get("currentSeconds")
                    if isinstance(clock, (int, float)) and math.isfinite(clock):
                        clock_by_game[gid] = float(clock)
                    actions = g.get("draftActions") or []
                    if actions:
                        parsed: list[DraftAction] = []
                        for a in actions:
                            draftable = a.get("draftable") or {}
                            drafter = a.get("drafter") or {}
                            if not draftable.get("name"):
                                continue  # revert marker: id+seq only
                            parsed.append(DraftAction(
                                seq=int(a.get("sequenceNumber") or 0),
                                kind=str(a.get("type") or ""),
                                team_id=str(drafter.get("id") or ""),
                                champion=str(draftable.get("name") or ""),
                            ))
                        if parsed:
                            game_rec(gid).draft = parsed
                    # Jungler waypoints from snapshot player positions.
                    # NOTE: snapshot games usually carry NO started/finished
                    # keys (both None), so liveness is NOT checked here;
                    # the 0-210 s clock window is the guard. A finished
                    # game keeps its final clock (far above 210 s in any
                    # real game), so it can never leak stale points in.
                    # NOTE 2: snapshot players usually carry NO character
                    # (only full-state events do), so the champion is
                    # resolved from the roster by player id instead.
                    if (isinstance(clock, (int, float))
                            and 0 <= clock <= JUNGLE_WINDOW_SECONDS):
                        bucket = int(clock // JUNGLE_BUCKET_SECONDS)
                        for team in g.get("teams") or []:
                            tid = str(team.get("id") or "")
                            for pl in team.get("players") or []:
                                champ = roster.get(
                                    (gid, str(pl.get("id") or "")))
                                if not champ:
                                    continue
                                grec = game_rec(gid)
                                grec.roster_players.setdefault(
                                    tid, {})[str(pl.get("id") or "")] = (
                                        str(pl.get("name") or ""), str(champ))
                                # Waypoints are recorded for jungle-role /
                                # flex champions AND for the ADC: the ADC is
                                # the reference point for resolving which
                                # jungle-role champion is the real jungler.
                                if role_of(champ) != "jungle" \
                                        and champ not in JUNGLE_FLEX \
                                        and role_of(champ) != "adc":
                                    continue
                                pos = pl.get("position") or {}
                                x, y = pos.get("x"), pos.get("y")
                                if not coords_finite(x, y):
                                    continue
                                wp = grec.jungle_waypoints.setdefault(
                                    tid, {}).setdefault(
                                        str(pl.get("id") or ""), {})
                                if bucket not in wp:
                                    wp[bucket] = normalise_xy(float(x), float(y))

            # --- jungler waypoints from player-actor positions -----------
            actor = ev.get("actor") or {}
            if actor.get("type") == "player" and current_game_id:
                state = actor.get("state") or {}
                game_state = state.get("game") or {}
                pos = game_state.get("position") or {}
                x, y = pos.get("x"), pos.get("y")
                clock = clock_by_game.get(current_game_id)
                if (coords_finite(x, y) and clock is not None
                        and 0 <= clock <= JUNGLE_WINDOW_SECONDS):
                    champ = roster.get(
                        (current_game_id, str(actor.get("id") or "")))
                    if champ and (role_of(champ) == "jungle"
                                  or champ in JUNGLE_FLEX
                                  or role_of(champ) == "adc"):
                        team_id = str(state.get("teamId") or "")
                        if team_id:
                            grec = game_rec(current_game_id)
                            bucket = int(clock // JUNGLE_BUCKET_SECONDS)
                            pid = str(actor.get("id") or "")
                            wp = grec.jungle_waypoints.setdefault(
                                team_id, {}).setdefault(pid, {})
                            if bucket not in wp:
                                wp[bucket] = normalise_xy(float(x), float(y))
                            grec.roster_players.setdefault(
                                team_id, {})[pid] = (
                                    str(state.get("name") or ""), str(champ))

            # --- event-type handling ---------------------------------------
            if etype == "grid-started-feed":
                rec.has_feed_start = True
                fid = (ev.get("target") or {}).get("id")
                if fid:
                    rec.feed_ids.add(str(fid))
            elif etype == "grid-validated-series":
                rec.final_validation = "validated"
            elif etype == "grid-invalidated-series":
                rec.final_validation = "invalidated"
            elif etype == "series-started-game":
                rec.started_games += 1
                if isinstance(ss, dict):
                    g = _game_of_snapshot(ss.get("games") or [])
                    if g is not None and g.get("id"):
                        current_game_id = str(g["id"])
            elif etype == "team-won-game":
                winner = (ev.get("actor") or {}).get("id")
                gid = None
                if isinstance(ss, dict):
                    for g in ss.get("games") or []:
                        for team in g.get("teams") or []:
                            if team.get("won") and str(team.get("id")) == str(winner):
                                gid = str(g.get("id"))
                                break
                        if gid:
                            break
                if gid is None:
                    gid = current_game_id
                if gid and winner:
                    game_rec(gid).winner_team_id = str(winner)
            elif etype == "team-picked-character":
                rec.delta_picks += 1
            elif etype == "team-banned-character":
                rec.delta_bans += 1
            elif etype == "team-!picked-character":
                rec.delta_pick_reverts += 1
            elif etype == "team-!banned-character":
                rec.delta_ban_reverts += 1
            elif etype in OBJECTIVE_TYPES:
                team_id = ((ev.get("actor") or {}).get("state") or {}).get("teamId")
                gid = current_game_id
                clock = clock_by_game.get(gid) if gid else None
                if gid and team_id and clock is not None:
                    game_rec(gid).objectives.append(
                        (int(clock), str(team_id), OBJECTIVE_TYPES[etype]))

    return rec
