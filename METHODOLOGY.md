# METHODOLOGY

> Skeleton. The full methodology is filled in by the pipeline worker as the
> aggregates and the model are built and validated.

## Data

- Source: GRID hackathon data, `lol/` — 745 pro series, 1,741 games
  (LCK, LEC, LTA North/South, LCS), plus `meta/*.csv` (teams, players,
  champions, patch, scores, rosters).
- Events used: draft events (`team-picked-character`,
  `team-banned-character`, `draftActions`), game results, objectives
  (drake, baron, herald, grub), kills, towers, gold, player positions
  (jungle pathing).
- Focus: LCS 2026 (Cloud9's league) as the primary scope, with LCK and LEC
  as comparators. Fearless Draft coverage (LCK Cup 2025 and 2025-2026 splits)
  to be verified during the build.
- Raw data is NOT committed to this repository (see README, data license
  note). Only aggregates derived for the demo live in `docs/data/`.

## Aggregates

- Opponent Draft DNA: pick/ban frequency per team, per game number, per side
  (blue/red), per patch; comfort picks per player; first-pick vs
  counter-pick tendency.
- Macro aggregates: jungle first-clear routes, early objective setup
  frequencies per opponent.
- (To be filled: exact aggregation scripts, output schemas, sample sizes.)

## Win-rate model

- Model: logistic regression over draft features, patch, and historical team
  strength.
- Training set: 1,741 games. Validation: out-of-sample (split and protocol
  to be documented here).
- The demo reports accuracy and calibration intervals alongside every
  prediction. The model is a decision support tool, not a fortune teller.
- (To be filled: feature list, coefficients summary, accuracy, calibration
  curve results, confidence intervals.)

## Fearless rules

- Champions picked in an earlier game of the series are locked for both
  teams for the rest of the series.
- The simulator enforces the shrinking pool automatically across BO3 and
  BO5, with per-player pool status and undo/redo.
- (To be filled: exact rule edge cases verified against the official
  Fearless Draft format, and test references in `tests/`.)

## Validation

- (To be filled: out-of-sample accuracy, calibration checks, sanity checks
  against known series, and known failure modes.)

## Caveats

- The model reflects historical pro play; it does not account for scrim-only
  strategies, roster changes after the training window, or patch-day
  shifts.
- "How to Win" cards are data-driven suggestions, not guarantees.
- (To be filled: further caveats found during validation.)
