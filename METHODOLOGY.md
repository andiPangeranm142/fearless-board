# METHODOLOGY

> How FEARLESS BOARD turns GRID LoL data into demo aggregates and a
> win-rate model. Every number below comes from the pipeline run
> documented in `VALIDATION.md` (8 Dec 2026), not from estimates.

## Data

- Source: GRID hackathon data, `lol/` (745 series, 1,741 games) plus
  `meta/*.csv` (teams, players, champions, patch, scores, rosters).
  Leagues: LCK, LEC, LTA North, LTA South, LCS. Date range: 15 Jan 2025
  to 13 Oct 2026. Patches: 15.1 to 16.17 (28 patches).
- The pipeline streams all 745 `.zst` files (1,614,668 batches,
  1,792,202 events) with streaming decompression only. Raw data is never
  decompressed to disk and never committed to this repository.
- Events used: draft events (`team-picked-character`,
  `team-banned-character`, `draftActions` in `seriesState`), game results
  (`team-won-game`), objectives (dragon, elder, baron, herald, void grub,
  Atakhan, scuttler), and player positions (jungle pathing).
- Cloud9 Kia is team id `47351`: 142 games, 90 wins, 52 losses, 7
  players, 94 champions. `Cloud9` (id 79) and `Cloud9 GC` (id 3429) have
  zero LoL games; they are VALORANT entries and are never used here.

## Draft reconstruction

- The authoritative draft source is the FINAL `seriesState` snapshot per
  `game_id` (the last snapshot carrying non-empty `draftActions`). Draft
  deltas are counted only for cross-validation, never used to rebuild a
  draft, because a remake can leave partial deltas under a temporary
  game id.
- Joins are by `game_id`, never by game number alone. Series 2885343 has
  a phantom second Game 1 (1 ban, unfinished) that would overwrite the
  real Game 1 draft under a number-only join.
- Standard draft pattern is `BBBBBBPPPPPPBBBBPPPP` (6 bans, 6 picks,
  4 bans, 4 picks). In the 1,695 clean games it holds in 1,681 games.
  Deviations: 1 game with a swapped pick/ban at draft sequence 12-13
  (2754353 Game 2, still 20 complete actions, used as-is) and 13 games
  missing 1-2 bans (picks always 10/10).
- Missing bans are treated as unknown, never as not banned. No values
  are imputed anywhere in the pipeline.
- Reconciliation: pick events 17,533 minus 173 reverts equals 17,360
  final snapshot picks (difference 0). Ban events 17,624 minus 288
  reverts equals 17,336, while final snapshots hold 17,342 bans
  (difference 6, or 0.03 percent: bans present only in snapshots).
- The winner comes from `team-won-game` events, cross-checked against
  `games.csv` (0 mismatches). Nexus events are not used as the winner
  source: one game was won without any nexus event.

## Quarantine

- 18 series ended invalid (`session_valid=False` in `games.csv`, matching
  exactly the set of series whose feed ends with
  `grid-invalidated-series` and no later re-validation). They contribute
  46 rows to `games.csv`, of which 44 are finished games.
- All 44 finished quarantined games are excluded from every aggregate
  and from model training. The clean set is 1,739 finished games minus
  44, or 1,695 games. All 1,695 have a complete 10/10 pick draft.
- The quarantine list is stored in `pipeline/quarantine.py` and repeated
  in `meta.json`, so the demo can explain the missing games. 47 other
  series were invalidated mid-feed and later re-validated; their data is
  complete and they are not quarantined.

## Fearless Draft rules, verified in this data

- For every multi-game series, the picked champions of Game N and Game
  M never overlap. Verified twice: from draft snapshots (555/555 clean
  multi-game series, 1,517 game pairs, 0 overlaps) and independently
  from `rosters.csv` (570/570 series, 1,559 pairs, 0 overlaps).
- The lock applies to both teams: no overlap within a team and none
  across teams. Bans do NOT lock: nearly every game pair shares at least
  one ban.
- There is no standard-draft control group in this dataset. Every
  multi-game series is Fearless. All "How to Win" effects are therefore
  WITHIN-Fearless (Game 1 vs later games, denied vs available comfort
  picks), never Fearless vs standard. The demo states this explicitly.
- Pool shrink (clean games): on average 0 champions locked before
  Game 1, 10 before Game 2, 20 before Game 3, 30 before Game 4, and 40
  before Game 5.

## Aggregates

All aggregates are built from the 1,695 clean games only, stored as
sparse arrays (only non-zero cells), and served from `docs/data/`
(total 4,182,424 bytes, 3.99 MB, budget 8 MB). Rows are objects with
the exact field names `docs/js/data.js` reads, so the demo loads them
without renaming: the extra verbosity over compact arrays is why the
total grew from 1.30 MB, and the 8 MB budget still has ample headroom.

| File | Bytes | Content |
|---|---|---|
| `meta.json` | 40,593 | 45 teams with short tags, 282 players, 156 champions with curated roles, 28 patches, tournaments, Fearless verification, quarantine list, `series_total`, `data_version`, `baseline_blue_winrate` |
| `draft_dna.json` | 1,693,084 | Per-team pick/ban rows (`{champion, game, side, n, wins}`), comfort picks per team (`{player, role, champion, n, win_rate}`), first-pick rows, `tendencies` (games, first-pick rate, counter-pick rate) |
| `pickban_rates.json` | 1,571,546 | Global pick/ban rows (`{champion, game, side, patch, pick_n, pick_wins, ban_n, games}`), non-zero cells only, plus per-patch trend rows |
| `fearless_pool.json` | 27,999 | Locked champions per team and game number, Game 1 to Game 2 pick transitions (top 10 per team, top 20 global) |
| `model.json` | 7,190 | Symmetric logistic regression coefficients in the exact form the browser uses (`intercept` 0, `blue_side`, `team_strength`, `champion_contrib`), split, metrics, calibration deciles, 95 percent interval |
| `model_rows.json` | 180,896 | 1,695 training rows (`columns` + `champions` + `rows`: game id, patch, game number, teams, 10 champion ids in draft order, winner, pre-game win-rate strength difference) |
| `jungle_routes.json` | 190,250 | Per-team first-clear archetypes (`{name, side, start, games, waypoints}`) plus raw traces for Cloud9 Kia only (134 of 142 games) |
| `objectives.json` | 183,711 | Per-team first-objective medians (`first_drake_median_s`, `first_herald_median_s`, `first_grub_median_s`, `first_baron_median_s`, p25/p75, secure rates) plus per-game timelines for Cloud9 games (`c9_timeline`) |
| `how_to_win.json` | 150,590 | Flat `cards` array (`{opponent_team_id, game, title, body, n, rate, delta_winrate, interval, evidence}`), 338 cards |
| `series_index.json` | 136,565 | Index of all 745 series plus `highlights` (Cloud9 5-game series and Cloud9 vs Team Liquid) and `demo_highlight` (FlyQuest vs Cloud9 Kia, 5 games, LTA North Split 2 2025 Playoffs) |

## Win-rate model

- Model: L2-regularized logistic regression, implemented in pure Python
  (no numpy or sklearn in the project venv), trained by full-batch
  gradient descent (600 epochs, learning rate 0.5).
- Target: blue side wins. The model is symmetric, in the exact form
  `docs/js/fearless.js` applies, so the demo reproduces the trained
  model instead of a lookalike:
  `logit = blue_side + sum(champion_contrib[c] for c in blue picks)
  - sum(champion_contrib[c] for c in red picks)
  + team_strength * (blue win-rate strength - red win-rate strength)`.
  The constant term is the blue-side edge, stored as `blue_side`;
  `intercept` is 0. Features: 157 total (one shared weight per
  champion, 156, plus team strength, 1).
- Draft-slot order is preserved in `model_rows.json`, but weights are
  shared per champion. With 1,695 rows, slot-specific weights
  (20 slots x 156 champions) would overfit badly.
- Team strength is the pre-game centred win rate (wins/games - 0.5),
  0.0 when a team has fewer than 3 prior games. It is computed
  chronologically over clean games only, so a game's feature uses only
  games played before it and no result leaks into its own feature.
  Patch is deliberately not a feature: the live model has no patch
  input, so a patch-weighted model could not be reproduced in the
  browser.
- Regularization: L2=3, selected by an inner time-based split of the
  2025 train set (fit on patches up to 15.11, validate on 15.14-15.18;
  best validation log-loss 0.661, vs 0.664 at L2=1 and 0.663 at L2=10).
  The 2026 test set was never used for this choice.
- Validation is time-based, not random: train on 1,253 games started
  before 2026-01-01 (patch 15.x), test on 442 games from 2026 onward
  (patch 16.x). A random split would leak the future into training.
- Results on the 2026 test set: accuracy 0.597, log-loss 0.676, Brier
  score 0.240. The baseline to beat is the blue-side win rate in the
  test set, 0.545 (52.8 percent overall, 919 of 1,739 finished games),
  not 50 percent. Train accuracy is 0.702 with log-loss 0.591, so the
  model overfits somewhat; the test numbers are the honest ones.
- Calibration (test set, per predicted-probability decile, n=44-46 per
  decile): mean predicted vs observed blue win rate runs 0.240 vs 0.386,
  0.342 vs 0.477, 0.424 vs 0.432, 0.489 vs 0.364, 0.543 vs 0.614, 0.595
  vs 0.591, 0.635 vs 0.545, 0.679 vs 0.636, 0.735 vs 0.591, and 0.816 vs
  0.804. The model is roughly calibrated with a slight conservative tilt
  at the extremes. Each decile ships with a Wilson 95 percent interval
  in `model.json`, and the demo must show intervals, not point
  predictions alone. The largest absolute decile deviation is 0.146,
  shipped as `interval_95`.
- Strongest champion weights: Pyke +0.424, Sett +0.384, Camille +0.376,
  Renekton +0.349, Aurelion Sol +0.309. Weakest: Smolder -0.506, Viego
  -0.427, Jhin -0.354, Qiyana -0.326, Leona -0.309. Blue-side edge
  +0.182, team strength weight +2.750. Champion weights are
  associations in past pro games, not causal effects: a champion's
  weight partly reflects which teams pick it.
- Train/serve note: the demo applies the model with each team's
  full-season win rate, while training used pre-game win rates, so live
  outputs are slightly more confident for strong and weak teams than
  the validated numbers. The difference is small (strength is bounded
  by 0.5 per team) and is disclosed here rather than hidden.
- Framing: the model is decision support, not a fortune teller. It
  estimates how draft composition and prior team strength
  related to the blue-side win probability in past pro games. It does
  not predict any single game.

## How to Win cards

- Each card compares the opponent's later-game win rate in two
  situations from the same series history: a Game 1 comfort pick was
  already picked in Game 1 (locked for the rest of the series under
  Fearless rules) vs it stayed open.
- Example (real numbers): DRX picked Xin Zhao in 10 Game 1s. When Xin
  Zhao was already picked in Game 1, their Game 2 win rate was 27
  percent (6/22) vs 53 percent (8/15) when it stayed open, a delta of
  -0.261 with a Wilson 95 percent interval of 0.132 to 0.482 on the
  denied rate. Cards are only emitted when both sides have at least 5
  games.
- Cards also cover Game N vs Game 1 win rates per team (80 game-number
  cards; 258 deny cards; 338 cards total across 38 opponents). All
  effects are within-Fearless; sample sizes are small (tens of games),
  so every card carries its n and interval, and the demo must not
  present a delta without them.

## Jungle routes

- Waypoints come from event-driven snapshots (about 1 sample per 4-5
  seconds per player) in the first 210 game seconds, downsampled to one
  point per 5 second bucket, normalized to a 0-1000 grid using the
  documented Summoner's Rift bounds (x, y in [300, 16000]). They are
  coarse waypoints, not a continuous per-second trace.
- The data has no role column, so roles come from a curated
  champion-to-role map (`pipeline/roles.py`, 156 champions; Locke is a
  mid-lane AP assassin and Zaahen a top-lane bruiser, both verified
  against public sources). A team can field two jungle-role champions
  (Rell support plus Skarner jungle, Gragas top plus Xin Zhao jungle),
  so the jungler is resolved per game by elimination: a candidate who
  sits on one lane for most of 15-210 seconds is a laner flexing a
  jungle champion; remaining ties are broken by distance from the team
  ADC. Ambiguous games are skipped, not guessed.
- Coverage: 3,219 of 3,390 team-games resolved (95.0 percent); 171
  unresolved (5.0 percent). Cloud9 traces: 134 of 142 games (94.4
  percent). Archetypes are per-10-second medians across a team's games
  in the same side and start quadrant (top or bot).

## Objectives

- Objective times use the game clock from the last snapshot before the
  event, so they are approximate within a few seconds (pauses exist, and
  the wall clock is never used for gameplay timing).
- Drake subtype (Infernal, Ocean, and so on) is not present in the
  events, so all elemental drakes are grouped as "dragon". Atakhan
  variants, elder dragon, baron, herald, void grub, and scuttlers are
  tracked separately.
- First-secure rate means the share of games in which the team took that
  objective first (among games where anyone took it).

## Caveats and limits

- Roles are curated, not observed. A flex pick can be misassigned in
  rare cases; the jungler resolver skips ambiguous games instead of
  guessing, and the skip rate is reported (5.0 percent).
- Position sampling is event-driven and irregular, with gaps of tens of
  seconds in some games. Archetype waypoints are medians, and raw
  traces exist for Cloud9 Kia only.
- Objective times are approximate (last snapshot clock). Drake subtypes
  are unavailable. Gold has no discrete event in the data and is not
  used.
- The model is trained on 1,695 pro games from 2025-2026. It does not
  transfer to solo queue, to other patches, or to teams outside the 45
  in this dataset. Patch 16.14, 16.15, and 16.16 have fewer than 10
  games each and are merged into "other" in pick/ban rates.
- The dataset contains no standard-draft games, so nothing here measures
  Fearless vs standard. Any claim of that form would be unsupported.

## Reproducibility

- Run: `python -m pipeline.build` from the repository root (Python
  3.12, `zstandard` and `pytest` only). It streams the raw data, checks
  every count in `VALIDATION.md` against the values verified in
  DATA_SPEC, writes the ten aggregates to `docs/data/`, and exits
  non-zero if any check fails or any series fails to process.
- Tests: `python -m pytest tests/` (28 tests: streaming integrity,
  quarantine, draft join by game id, remake temp id, two-feed file,
  Fearless check, model, aggregates, jungler resolution).
- Pipeline layout: `pipeline/gridio.py` (streaming reader with
  frame-boundary checks), `pipeline/extract.py` (per-series extraction),
  `pipeline/aggregate.py` (game table and the ten aggregates),
  `pipeline/model.py` (logistic regression, win-rate strength, calibration),
  `pipeline/quarantine.py` (18 quarantined series),
  `pipeline/roles.py` (curated champion roles).
