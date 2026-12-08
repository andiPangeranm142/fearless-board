# FEARLESS BOARD — C9 LoL Draft Command Center

A Fearless Draft-ready League of Legends draft console. It simulates full
pick/ban phases across a best-of series, predicts opponent picks from 1,741
pro games, and shows the live win-rate impact of every pick and ban.

Built for the **Cloud9 x JetBrains Hackathon 2026, Category 2 (League of
Legends)**. This is the second entry by the same author; the first entry
(SIGHTLINE, Category 1 VALORANT) lives in a separate repository.

## Features

1. **Fearless Draft Simulator** — Interactive BO3/BO5 draft board. The
   champion pool shrinks automatically between games under Fearless rules:
   champions already picked are locked for the rest of the series. Includes
   per-player pool status, undo/redo, and save/load of draft scenarios.
2. **Opponent Draft DNA** — A draft fingerprint per opposing team: most
   frequent picks and bans per game number, side (blue/red), and patch;
   comfort picks per player; first-pick vs counter-pick tendencies.
3. **Live Draft Winrate Impact** — A calibrated model (logistic regression
   over draft features, patch, and historical team strength, trained on 1,741
   games and validated out-of-sample) that shows the predicted win-rate shift
   every time a pick or ban is added, with honest calibration disclosure
   (accuracy and intervals), not magic numbers.
4. **How to Win Cards** — Data-driven counter-strategy recommendations in
   the format the organizers themselves exampled, e.g. "Ban Sejuani in Game 1:
   the opponent picks it 70% of the time; their Fearless Game 2 win rate drops
   about 15%."
5. **Macro Context** — Jungle pathing heatmaps (first clear routes) and
   early-game objective setups of the opponent, as supporting context for
   draft insight.
6. **Draft Prep Sheet** — A one-page export: priority ban/pick plan, opponent
   DNA, and macro notes.

## Demo

The live demo is a static site in `docs/` (GitHub Pages). It follows one
real BO5 series: "C9 vs TL, Game 3 — the pool has already shrunk, here is the
best pick."

### Run the demo locally

```bash
python3 -m http.server 8000 --directory docs
```

Then open http://localhost:8000 in a browser.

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

- **Junie CLI (AI Coding Agent)** — two independent code reviews of the
  finished build (pipeline + frontend, 8 Dec 2026): 40 findings, 9 High,
  with safe fixes applied and reproduction tests. Reports in
  `.junie/reviews/`. Junie reviewed the build; it did not write the
  pipeline, the model, or the app.
- **JetBrains IDE project structure** — the repo is a structured
  PyCharm/WebStorm project (`.idea/` run configurations for aggregate
  build, model training, pytest, and demo server). JetBrains Air was not
  used in this build.

See `AI_SHOWCASE.md` for the full AI-powered workflow story and
`METHODOLOGY.md` for the data and modeling approach.

## License

MIT. See [LICENSE](LICENSE).
