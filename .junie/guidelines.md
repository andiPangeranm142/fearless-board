# Junie Guidelines — FEARLESS BOARD

FEARLESS BOARD is the Cloud9 x JetBrains Hackathon 2026 entry for Category 2
(League of Legends): a Fearless Draft-ready LoL draft console.

## Project rules

- All project content is in English. No em-dash anywhere in code, docs, UI
  copy, or video text.
- No placeholders, dummy buttons, dead links, or fake features. If a feature
  cannot be built yet, say so honestly instead of faking it.
- The win-rate model must be honest about calibration: always report
  accuracy and intervals alongside predictions. Never present a prediction
  as a certainty.
- Raw GRID data is NEVER committed. Only small aggregates live in
  `docs/data/`. The `.gitignore` excludes `data/`, `*.zst`, `*.jsonl`,
  `*.parquet`, `*.sqlite`, and `*.duckdb`. Verify with
  `git ls-files | grep -Ei '\.(zst|jsonl|parquet|sqlite|duckdb)$'` before
  every push.
- Fearless Draft rules: champions picked in an earlier game of a series are
  locked for both teams for the rest of the series. The simulator must
  enforce this across BO3 and BO5, with tests in `tests/`.
- Keep the demo static and dependency-free: plain HTML/CSS/JS under `docs/`,
  runnable with `python3 -m http.server`.

## Repository layout

- `docs/` — static demo site (GitHub Pages): `data/` aggregates, `js/` app,
  `css/` styles.
- `pipeline/` — Python pipeline: aggregates, model training, validation.
- `tests/` — tests for the Fearless engine and the model.
- `video/` — demo video notes and script only, no large media files.
- `METHODOLOGY.md` — data, aggregates, model, Fearless rules, validation.
- `AI_SHOWCASE.md` — Best AI-Powered Workflow Story (bonus prize).

## Tooling

- Junie CLI reviews the pipeline, model, and board app (two independent
  reviews, 8 Dec 2026; reports in `.junie/reviews/`). It did not build them.
- JetBrains Air was not used in this build.
- PyCharm project structure for the Python pipeline and model; WebStorm
  project structure for the board UI.
- Run configurations live in `.idea/runConfigurations/`.
