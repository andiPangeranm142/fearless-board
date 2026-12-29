# METHODOLOGY

> How FEARLESS BOARD turns GRID LoL data into demo aggregates and a
> win-rate model. Every number below comes from the pipeline run
> documented in `VALIDATION.md` (8 Dec 2026 rebuild), not from estimates.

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
  from `rosters.csv` (555/555 clean multi-game series, 1,517 pairs,
  0 overlaps; roster rows from quarantined series are excluded, so the
  old 570/1,559 all-rows count is not used).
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
(total 4,670,990 bytes, 4.45 MB, budget 8 MB). Rows are objects with
the exact field names `docs/js/data.js` reads, so the demo loads them
without renaming: the extra verbosity over compact arrays is why the
total grew from 1.30 MB, and the 8 MB budget still has ample headroom.

| File | Bytes | Content |
|---|---|---|
| `meta.json` | 40,649 | 45 teams with short tags, 282 players, 156 champions with curated roles, 28 patches, tournaments, Fearless verification, quarantine list, `series_total`, `data_version`, `baseline_blue_winrate` |
| `draft_dna.json` | 1,698,556 | Per-team pick/ban rows (`{champion, game, side, n, wins}`), comfort picks per team (`{player, role, champion, n, win_rate}`), first-pick rows, `tendencies` (games, first-pick rate, counter-pick rate), `ban_games` complete-ban denominators (all + per game/side) |
| `pickban_rates.json` | 2,049,282 | Global pick/ban rows (`{champion, game, side, patch, pick_n, pick_wins, ban_n, games}`), non-zero cells only, plus per-patch trend rows; each row also carries `exposure_games` (games in scope) and `complete_ban_games` (games with complete bans for that side) |
| `fearless_pool.json` | 27,999 | Locked champions per team and game number, Game 1 to Game 2 pick transitions (top 10 per team, top 20 global) |
| `model.json` | 12,492 | Symmetric logistic regression coefficients in the exact form the browser uses (`intercept` 0, `blue_side`, `team_strength`, `champion_contrib`), split, metrics, calibration deciles, 95 percent interval, plus `validation.served` (retrospective served-formula replay on the test set) |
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
  test set, 0.545 (52.6 percent overall in clean games, 892 of 1,695),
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
  full-season win rate as of the end of the data (13 Oct 2026), with
  the same <3-games minimum as training, while training used pre-game
  win rates. The skew is NOT slight, and the old wording that called
  it "slightly more confident" was wrong. Measured by replaying the
  exact served formula on the 442 test rows: served probabilities
  shift by a mean of 3.9 points (median 1.8, p90 11.0, max 33.5),
  108/442 rows (24.4%) shift by more than 5 points, 48 by more than
  10 points. Retrospective served-formula replay accuracy is 0.638 (log-loss 0.641, Brier
  0.225), vs trained-feature accuracy 0.597 (log-loss 0.676, Brier
  0.240): the served pipeline happens to score better on this test
  set, but that is not a claim that it is better in general. The
  board puts the primary 59.7% trained result first next to completed
  drafts and labels 63.8% as a retrospective full-season-strength replay,
  not a prospective claim. A partial draft shows no validated accuracy
  claim, because both figures were measured on completed drafts only.
- Framing: the model is decision support, not a fortune teller. It
  estimates how draft composition and prior team strength
  related to the blue-side win probability in past pro games. It does
  not predict any single game.

## Next Action, reply check, Pool Pinch, and series equity

The decision panel ranks only champions that pass the same legality check as
the pool: not used in this game and not locked by Fearless. Scores are
ranking points with every component shown in the interface. They are not
probabilities and they were not fitted to held-out draft outcomes.

For a ban, the components are tracked comfort pressure, target pick
frequency with wins and games, tracked pool pinch gain, global pick and ban
presence. Bans do not enter the pick win-rate model, and a ban does not
lock a champion for later games. Negative deny evidence is used only for
a Game 1 pick that takes tracked target comfort away, because the card
measures later games after that champion was picked and locked in Game 1.
It is an association, not a causal effect. For a pick, the components are the pick
model shift for the acting team, tracked actor comfort, acting team pick
history, deny value against tracked target comfort, open role fit, and a
shrunk global champion record. Partial draft model shifts carry no validated
accuracy claim. Comfort wins are rounded from the shipped win rate and game
count, so the interface shows wins over games rather than a bare rate.

Tracked comfort means the strongest comfort rows shipped in
`draft_dna.json`, not a complete player pool. Pool pinch severity combines
the unavailable share of tracked comfort games, weighted at 70 points, with
a remaining-count term of 30, 18, or 6 points when one, two, or more tracked
champions remain. Unavailable means Fearless locked, already used in this
game, or banned in this game. The best target is the remaining tracked
champion with the most comfort games for that player.

Series equity starts from the recorded score. The current game uses the
partial draft model estimate. Later games use the no-pick model estimate
with the current sides, because future sides and drafts are unknown. The
save-or-burn note compares tracked comfort share with the estimated chance
that the series reaches a later game. It is decision support, not a causal
estimate of saving a champion. Flex roles, lane matchups, patch form, and
player availability are not measured.

### Two-ply reply check

Candidates are played on a cloned series in base-score order. The beam
is exact for the shown five, not a fixed top twelve: the lookahead
component has a known maximum gain for each step pattern, so evaluation
stops only when every unevaluated candidate's base score plus that
maximum can no longer reach the fifth shown adjusted score. If the snake gives the acting team another step before the
opponent acts, that step is filled with the acting team's top ranked
remaining action. The opponent's strongest legal reply is then scored
with the same scorer, and its cost is added to the candidate as a
disclosed lookahead component: a pick reply costs its clamped model
points (model shift times 260, clamped to -10 to 20), a ban reply costs
0.12 times its clamped ranking score (0 to 90), and any intervening
same-side pick adds its clamped model points back. The total lookahead
component is clamped to -20 to 12 points, and the shown five are re-ranked
after it is applied. Where the candidate and the reply are both picks,
the card also shows the net pick model shift after the reply. The reply
check assumes the opponent takes the top ranked answer; it is not a
prediction of opponent behaviour, and like the base score it was not
fitted to held-out draft outcomes. Bans still never enter the pick model:
a ban reply is priced in ranking points only.

### Composition check and pair history

The composition check reports role coverage for both fives (covered, open,
and duplicated roles from the curated champion role map) and the
strongest pair records among the picks already made, computed in the
browser from the shipped `model_rows.json` clean games. A same-team pair
record counts games where both champions were picked by the same team; a
cross-team pair record counts every game where they were picked against
each other, pooling both side orientations, with wins counted for the
named champion's team. Only pairs with at least 8 shared games are shown, always with
wins, losses, and sample size, and candidate picks show their strongest
pair record with a current teammate and against a current opponent pick.
Pair history is descriptive only and carries no ranking points. Adding
shrunk pair synergy and counter terms to the win-rate model was tested on
the held-out split and made log-loss worse in every configuration tried
(see VALIDATION.md and `pipeline/pair_validation.py`), so the board shows
the counts and lets the coach judge instead of scoring noise. Pair
records mix patches, teams, and players; they are not lane matchup or
synergy effects.

### Self-scout splits and series plan

The Cloud9 self-scout derives records by game number and side from the
draft DNA pick rows: every clean game contributes exactly five picks for
a team, so wins and games in any slice are the pick-row sums divided by
five. Cloud9's shipped record is 90-52 overall, 50-19 on blue side and
40-33 on red side, with Game 4 at 4-6 and Game 5 at 2-4. These are
associations over the full dataset, not side-choice effects: opponent,
patch, and series state differ across slices, and the late-game samples
are small, so every split is shown with its counts. The prep sheet series
plan combines the strongest negative Game 1 deny associations for the
opponent (with both sample sizes and a status that says whether the
Game 1 pick is still possible, already locked, banned away, or
historical after Game 1), the tracked Cloud9 comfort still
available per player, the self-scout splits, and pool arithmetic: each
finished game locks ten more champions for both teams.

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

## Known limitations from independent review (8 Dec 2026)

An independent review (Junie, `.junie/reviews/pipeline-2026-12-08.md`)
found 20 pipeline findings. Three changed shipped numbers and were
fixed by the 8 Dec 2026 rebuild: the quarantine leak into metadata
(#11, baseline and player/tournament counts now clean-only), the
train/serve team-strength skew and full-draft accuracy on partial
scores (#4/#5, served pipeline re-validated, accuracy withheld on
partial drafts), and missing bans in displayed ban rates (#12,
complete-ban denominators carried per cell). The rest below had zero
measured impact on shipped numbers and are documented here with the
evidence, not fixed by changing data.

- **#6 Quarantine is a fixed list, not a validity check.** All 44 LoL
  rows with `session_valid=False` in `games.csv` are exactly the 44
  quarantined finished rows; all 1,695 clean rows have
  `session_valid=True`. No bad series is in the clean set today. The
  latent risk stands: the build checks the quarantine count (44) but
  never reconciles per-series `session_valid` or final feed validation
  state, so a future invalid series not on the fixed list would pass
  silently. Build-hardening item for the next rebuild.
- **#7 Attempts and feed sessions sharing a game ID are merged.** The
  code keeps one record per game ID and a later empty snapshot does not
  clear a draft. Measured impact is zero: exactly one multi-feed file
  exists, series 2885343 (2 feed ids), which is quarantined; 42 feed
  game ids across 37 series exist in the feeds but not in `games.csv`
  (remake / temporary ids) and are never joined into any aggregate,
  because the game table iterates `games.csv` rows only.
- **#8 Missing drafts and invalid winners can still count as clean.**
  Measured impact is zero: 2 rows in `games.csv` lack a winner, both
  unfinished and excluded from clean data; 0 of the 1,695 clean games
  lack a draft, a full 10/10 draft, or an event winner, and 0 have an
  event winner that disagrees with the csv. `model_rows.json` holds
  1,695 rows although the model builder drops any row with a missing
  winner or fewer than 5 picks per side, which independently confirms
  it. The failure mode is real in code (a `None` winner is falsy, so
  the old metadata builder would credit red picks with the win), so
  future builds must validate winner membership and draft
  completeness before use.
- **#9 Winner events can be attributed to an earlier game.** The
  extractor takes the first snapshot game where the winning team has
  `won=True`. Measured impact is zero: 0 clean games lack an event
  winner and 0 have one that disagrees with the csv. Every aggregate
  uses the csv winner, not the event winner, so even a misattribution
  would not change a shipped number, only the validation check's
  sensitivity.
- **#10 Fearless verification can hide duplicate game numbers.** The
  checker overwrites an earlier clean game's picks when two rows share
  a series and game number. Measured impact is zero: exactly one
  duplicate (series, game_number) pair exists in `games.csv`, 2885343
  Game 1, which is quarantined; no clean series has a duplicate game
  number.
- **#13 Pick/ban cell `games` is an occurrence count, not exposure.**
  In every one of the 9,877 rate rows and 2,384 `patch_trend` rows,
  `games` equals `pick_n + ban_n` exactly: it counts champion
  occurrences, not games played. No displayed number is wrong because
  of this (the pool UI shows counts only, and `docs/js/data.js` warns
  that the denominators overlap), but a naive rate from the field is
  wrong by a factor of 2-3: Xin Zhao naive pick rate 487/670 = 72.7%
  vs true per-game 487/1,695 = 28.7%; Azir naive ban rate 616/1,009 =
  61.1% vs true 616/1,695 = 36.3%. The rebuild adds a real exposure
  denominator per cell (`exposure_games` and `complete_ban_games` in
  `pickban_rates.json`); never compute a rate from `games`.
- **#15 Jungle resolution guesses when there is no comparable ADC
  sample.** An instrumented replay over all 3,390 clean team-games
  found 0 resolutions by the arbitrary player-ID tiebreak (the code
  path never fired) and 0 with one side at zero distance: 2,225 single
  candidates, 859 by lane elimination, 135 by ADC distance with real
  overlapping buckets, 171 skipped (23 no ADC reference, 141 no
  candidate, 7 too close to call). Off-role jungle capture gap: 688
  clean team-games roster Gwen or Rumble; 666 of those also field a
  jungle-role or flex champion, and the remaining 22 field no
  jungle-role champion at all and fail safe into the no-candidate
  skips, so no archetype route comes from an arbitrary decision.
- **#16 Streaming output size is not bounded by the compressed chunk
  size.** Build-time memory behaviour only; no aggregate field depends
  on it and no shipped number changes. Engineering backlog.
- **#18 Snapshot IDs are not normalized consistently.** No current
  impact: the full re-extraction found 0 clean games missing their
  extract record, and the 42 feed game ids with no csv row are all
  UUID-formatted temporary/remake ids, never joined into aggregates.
  Hardening item: normalize IDs at ingestion.

Frontend limitation carried from the same review (frontend #10): team
sides were fixed per series (Cloud9 Kia on blue), so a series with
Cloud9 on red could not be simulated. Fixed 10 Dec 2026 with a
per-game side selector: each game records its own blue/red assignment
(Swap sides button on the draft board), the next game inherits the
previous game's sides, the win-rate model applies team strength by
the current game's sides, and wins are credited to the team, not the
slot, so the series score stays correct when sides swap. Sides freeze
once a game has a winner. The default is unchanged (Cloud9 Kia on
blue), so the demo video scenario stays valid.

## Reproducibility

- Run: `python -m pipeline.build` from the repository root (Python
  3.12, `zstandard` and `pytest` only). It streams the raw data, checks
  every count in `VALIDATION.md` against the values verified in
  DATA_SPEC, writes the ten aggregates to `docs/data/`, and exits
  non-zero if any check fails or any series fails to process.
- Tests: `python -m pytest tests/` (67 tests: streaming integrity,
  quarantine, draft join by game id, remake temp id, two-feed file,
  Fearless check, model, aggregates, jungler resolution, clean-only
  metadata, complete-ban denominators, served validation, pair-term held-out experiment) and
  `node --test tests/fearless.test.mjs tests/data.test.mjs
  tests/decision.test.mjs tests/smoke.test.mjs tests/browser.test.mjs` (65 tests: engine, decision support with reply check, composition check, self-scout splits,
  data selectors, page skeleton, jsdom browser flows including
  side-selector swap/undo/redo, per-game side independence and winner
  credit, save/load with swap, keyboard-only drafting, focus
  preservation, scenario validation and delete, confirm-before-discard).
- Pipeline layout: `pipeline/gridio.py` (streaming reader with
  frame-boundary checks), `pipeline/extract.py` (per-series extraction),
  `pipeline/aggregate.py` (game table and the ten aggregates),
  `pipeline/model.py` (logistic regression, win-rate strength, calibration),
  `pipeline/quarantine.py` (18 quarantined series),
  `pipeline/roles.py` (curated champion roles),
  `pipeline/pair_validation.py` (held-out pair-term experiment over the
  shipped aggregates).
