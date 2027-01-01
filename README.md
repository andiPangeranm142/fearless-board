# FEARLESS BOARD - C9 LoL Draft Command Center

A Fearless Draft-ready League of Legends draft console. It simulates full
pick/ban phases across a best-of series, reads opponent draft tendencies
from 1,741 pro games, ranks five legal next actions with a two-ply reply
check and evidence, and shows tracked comfort pool pressure, a
composition check, and a Cloud9 self-scout across the series.

Built for the **Cloud9 x JetBrains Hackathon 2026, Category 2 (League of
Legends)**. This is the second entry by the same author; the first entry
(SIGHTLINE, Category 1 VALORANT) lives in a separate repository.

## Features

1. **Fearless Draft Simulator** - Interactive BO3/BO5 draft board. The
   champion pool shrinks automatically between games under Fearless rules:
   champions already picked are locked for the rest of the series. Includes
   per-player pool status, undo/redo, and save/load of draft scenarios.
2. **Opponent Draft DNA** - A draft fingerprint per opposing team: most
   frequent picks and bans per game number, side (blue/red), and patch;
   comfort picks per player; first-pick vs counter-pick tendencies.
3. **Next Action, Reply Check + Pool Pinch** - Five legal pick or ban
   actions for the current step, each with disclosed ranking points
   (labelled "ranking points, not %" in the interface, never a percent
   or probability) and
   numerator and denominator evidence. Bans are scored from tracked
   comfort, target pick history, pool pinch gain, and global presence.
   Picks add model shift, actor comfort, team history, deny value, role
   fit, and a save-or-burn note. Every shown action also carries a
   two-ply reply check: the candidate is played on a cloned series, any
   same-side snake steps are filled with the top ranked remaining action,
   and the opponent's strongest legal reply is scored with the same
   scorer and priced into the ranking as a disclosed lookahead component,
   with the net pick model shift after that reply where both actions are
   picks. The pinch table shows, per tracked player, which comfort
   champions remain, which are unavailable, and the best target. Series
   equity is a simple estimate from the current score, the partial draft
   model for this game, and the no-pick model for later games.
4. **Composition Check + Cloud9 Self-Scout** - Role coverage for both
   fives plus the strongest same-team and cross-team pair records among
   the picks already made, each with wins, losses, and sample size. Pair
   history is descriptive and carries no ranking points: adding shrunk
   pair synergy and counter terms to the win-rate model made held-out
   log-loss worse in every configuration tried (reproduce with
   `python3 pipeline/pair_validation.py`). The self-scout shows Cloud9's
   record by game number and side next to the opponent's, from the same
   draft DNA rows, with Cloud9's own tracked comfort pinch.
5. **Live Draft Winrate Impact** - A symmetric logistic regression model
   over champion contributions and pre-game team strength, trained on 1,695
   clean games and validated out of sample by time. It shows the predicted
   win-rate shift as picks are added (bans do not enter the model), with
   honest calibration disclosure. The primary time-held-out result is 59.7% on completed drafts against a 54.5% blue-side-only baseline. A retrospective served-formula replay with full-season team strength gives 63.8% and is not a prospective accuracy claim. Partial drafts carry no validated accuracy claim.
6. **How to Win Cards** - Data-driven counter-strategy recommendations with
   sample sizes and confidence intervals, computed within Fearless from
   later-game results when an opponent comfort pick was already locked or
   remained available.
7. **Macro Context** - Jungle first-clear route archetypes and early-game
   objective timings for the opponent, as supporting context for draft
   insight.
8. **Draft Prep Sheet** - A one-page A4 export: priority picks to take or
   deny, reply check, Game 1 deny targets, tracked comfort to protect,
   self-scout splits, series pool plan, opponent DNA, and macro notes.
   The priority deny list is tracked history, not the current
   recommendation: it never overrides the Next Action ranking, and the
   sheet labels it that way next to the Next Action line.

## Interface

Draft arena floodlight: a deep violet arena hero with lime floodlight
accents over a light court, blue and red team rails around a centre
draft-order spine, champion tiles with name search and role filters,
and a hamburger section menu on phones. An outside check by maskur
ramadhan passed the Start here guide on desktop and physical phone,
with eight labelled evidence images:
https://maskurramadhan.github.io/sealedbureau-evidence-maskur-ramadhan/cloud9-panduan-20261230/
That check is outside-operator evidence for those surfaces, not an
adopter or analyst endorsement.

## Demo

Open the live application: https://andipangeranm142.github.io/fearless-board/

No account, API key, installation, or build step is required. The demo
opens on a fresh best-of-five series with Cloud9 Kia on blue side against
Team Liquid Alienware on red side: Game 1, step 1 of 20, with the full pool of 156
champions available and none locked yet. Pick any other opponent from the
selector, switch between BO3 and BO5, and swap sides per game; champions
picked in a finished game lock automatically for the rest of the series
under Fearless rules.

### Run the demo locally

```bash
python3 -m http.server 8000 --directory docs
```

Then open http://localhost:8000 in a browser. The JSON aggregates needed by
the application are already included in `docs/data/`, so the local demo does
not need the raw GRID dataset or any external service.

## Repository structure

```
fearless-board/
├── docs/            # Static demo site (GitHub Pages)
│   ├── data/        # Aggregated demo data only (no raw GRID data)
│   ├── js/          # Draft board app (simulator, DNA, win-rate panel)
│   └── css/         # Styles
├── pipeline/        # Python pipeline: aggregates, model training, validation
├── tests/           # Tests for the Fearless engine and the model
├── video/           # Demo video notes and script (no large media files)
├── .junie/          # Junie CLI guidelines and MCP config (AI workflow evidence)
├── .idea/           # JetBrains IDE project files and run configurations
├── METHODOLOGY.md   # Data, aggregates, model, Fearless rules, validation
└── AI_SHOWCASE.md   # Best AI-Powered Workflow Story (bonus prize)
```

## Data and license note

The project is built on GRID data provided for the hackathon: 745 pro series
(1,741 games: LCK, LEC, LTA North/South, LCS), covering draft events,
game results, objectives, kills, towers, gold, and player positions.

**Raw GRID data is NOT in this repository.** The `data/` directory and all
raw formats (`.zst`, `.jsonl`, `.parquet`, `.sqlite`, `.duckdb`) are excluded
by `.gitignore`. Only small aggregated files derived for the demo live in
`docs/data/`. GRID data is used for the hackathon only, under the hackathon
data terms.

## Tooling

- **Junie CLI (AI Coding Agent)** - two independent code reviews of the
  finished build (pipeline + frontend, 8 Dec 2026): 40 findings, 9 High,
  a focused decision panel review on 19 Dec 2026 with 8 findings, and a
  reply check and composition review on 25 Dec 2026 with 10 findings.
  Safe fixes were applied with reproduction tests. Reports in
  `.junie/reviews/`. Junie reviewed the build and later implemented one narrow temporal-evaluation guard with regression tests; it did not write the pipeline, model, or app as a whole.
- **JetBrains IDE project structure** - the repo is a structured
  PyCharm/WebStorm project (`.idea/` run configurations for aggregate
  build, model training, pytest, and demo server). JetBrains Air was not
  used in this build.

See `AI_SHOWCASE.md` for the full AI-powered workflow story and
`METHODOLOGY.md` for the data and modeling approach.

## Tests

```bash
python -m pytest tests/
node --test tests/fearless.test.mjs tests/data.test.mjs tests/decision.test.mjs tests/smoke.test.mjs tests/browser.test.mjs
```

The Python suite (67 tests) covers streaming integrity, quarantine, the
draft join, Fearless checks, the model, the served aggregates, and the
pair-term held-out experiment. The Node suite (65 tests) covers the
draft engine, data selectors, decision support with the reply check,
composition check, self-scout splits, and the browser flows, including
side swaps, undo/redo, and save/load.

## License

MIT. See [LICENSE](LICENSE).
## Start here

Choose **Opponent** and **Series format**, read **Next Action**, then tap **Use this ban** or **Use this pick** on the move you choose. The demo repeats these three steps at the top and explains ranking points, reply cost, and the picks-only win-rate model in plain English.
