# docs/data - FEARLESS BOARD aggregates

Static JSON aggregates for the demo, per `~/workspace/cloud9/fearless-board-work/DATA_SPEC.md` section 6.1.
The demo loads all 10 files; no raw data (`.zst` / `.jsonl` / `.parquet`) is ever committed.

## Files

| File | Content | Key |
|---|---|---|
| `meta.json` | Teams (45), players (282), champions (156, curated roles), patches (28), tournaments, date range, quarantine list (18 series) | - |
| `draft_dna.json` | Per-team pick/ban rows (`{champion, game, side, n, wins}`) + comfort picks per player + first-pick/counter-pick tendencies | `teams[team_id]` |
| `pickban_rates.json` | Global pick/ban rows (`{champion, game, side, patch, games, pick_n, ban_n}`), non-zero cells only | `rates[]` |
| `fearless_pool.json` | Locked champions after each game + conditional next-pick transitions per team | `teams[team_id]` |
| `model.json` | Logistic-regression coefficients (`intercept`, `blue_side`, `team_strength`, `champion_contrib`) + out-of-sample validation (accuracy, log-loss, calibration deciles, 95% interval) | - |
| `model_rows.json` | Training rows (`game_id`, patch, game number, sides, 20 champion ids, winner) | `rows[]` |
| `jungle_routes.json` | First-clear archetypes per team (`waypoints` as `[t, x, y]`, 0-1000) + raw traces for C9 Kia only | `archetypes[team_id]` |
| `objectives.json` | Per-team x game objective medians (first drake/herald/grub/baron, secure rates) + C9 game timelines | `teams[team_id]` |
| `how_to_win.json` | Precomputed cards per (opponent, game) with `n`, `rate`, `delta_winrate`, `interval`, `evidence` | `cards[]` |
| `series_index.json` | 745-series index + `demo_highlight` (FlyQuest vs Cloud9 Kia, 5 games, LTA North Split 2 2025 Playoffs) | `series[]` |

## Status: real aggregates (not fixtures)

The files in this directory are **real aggregates** built by
`python -m pipeline.build` from the GRID LoL raw data (745 series,
1,741 games, 1,695 clean games after quarantining 44 games from 18
invalid series). Sizes below are from the 8 Dec 2026 rebuild; total
4,670,990 bytes (4.45 MB, budget 8 MB).

| File | Bytes |
|---|---|
| `meta.json` | 40,649 |
| `draft_dna.json` | 1,698,556 |
| `pickban_rates.json` | 2,049,282 |
| `fearless_pool.json` | 27,999 |
| `model.json` | 12,492 |
| `model_rows.json` | 180,896 |
| `jungle_routes.json` | 190,250 |
| `objectives.json` | 183,711 |
| `how_to_win.json` | 150,590 |
| `series_index.json` | 136,565 |

Model (symmetric logistic regression, time-based split): test accuracy
0.597, log-loss 0.676, Brier 0.240, vs blue-side baseline 0.545.
Served pipeline (exact formula the board shows, full-season team
strengths): test accuracy 0.638, log-loss 0.641, Brier 0.225. The
clean blue-side baseline is 0.526 (892 of 1,695 clean games). See
`VALIDATION.md` in the repo root for the full run report and
`METHODOLOGY.md` for the method.

Regenerate with `python -m pipeline.build` from the repo root. Never
commit raw data (`.zst` / `.jsonl` / `.parquet`) here, only these
aggregates.

## Data quirks the demo should know

- Graves has no row in `characters.csv` (155 names there vs 156 draft
  champions). Its id is the deterministic fallback `missing-graves`,
  used identically in `meta.json` and the draft aggregates.
- 13 clean games are missing 1-2 bans; missing bans are unknown, never
  zero-filled.
- The demo applies the model with each team's full-season win rate
  (as of the end of the data, 13 Oct 2026), with the same <3-games
  minimum as training; live outputs are the served pipeline, whose
  accuracy on the test set is reported in `model.json`
  (`validation.served`) and in `VALIDATION.md`. See METHODOLOGY.md.

## Field definitions

- `pickban_rates.json` rate rows: `games` is an **occurrence count**
  (`pick_n + ban_n`), NOT the number of games in scope. Never compute
  a rate by dividing by `games`: a naive Xin Zhao pick rate would be
  487/670 = 72.7% vs the true per-game 487/1,695 = 28.7%. Use
  `exposure_games` (games in that game/side/patch scope) for pick
  rates and `complete_ban_games` (games in scope with 5 bans for that
  side) for ban rates. `patch_trend` rows carry `exposure_games` as
  the patch-group game total.
- `draft_dna.json` per-team `ban_games`: `{all, by_game_side}` counts
  games where the team's bans are complete (5 bans). Displayed ban
  rates divide by `ban_games`, never by the team's total games.
