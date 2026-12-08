# AI SHOWCASE: Best AI-Powered Workflow Story

> This document is the entry's submission for the Bonus Prize: Best
> AI-Powered Workflow Story. It records what the AI actually did, honestly:
> Junie was available for this build but was not used to build the data
> pipeline. The pipeline was built by the Muse agent (forza) directly from
> DATA_SPEC, with the human reviewing each decision.

## The workflow

FEARLESS BOARD was built with an AI-first workflow:

- **Muse agent (pipeline builder):** read DATA_SPEC end to end, then built
  the streaming Python pipeline (`pipeline/`), the win-rate model, the
  validation checks, and the methodology docs. Every claim in the docs was
  verified against the real run numbers before it was written.
- **JetBrains scaffolding in this repo:** `.junie/guidelines.md` (Junie
  guidelines and MCP config), `.air/` (Air orchestration and review
  artefacts), and `.idea/runConfigurations/` (PyCharm and WebStorm run
  configurations) are part of the repo setup. Junie itself was not run
  for the pipeline work in this build; the record here says so instead of
  claiming otherwise.
- **Human review (Andi Pangeran Maulana):** every major decision was the
  human's: the entry concept, the symmetric model form that matches the
  demo's browser formula, the within-Fearless framing for How to Win, and
  the final submit decision.

## What the AI did, and what the human decided

- The AI chose the implementation details: streaming `.zst` reads with
  frame-boundary checks, draft reconstruction from the final seriesState
  snapshot joined by `game_id`, jungler resolution by elimination plus
  ADC distance, and a pure-Python logistic regression (no numpy) so the
  pipeline runs anywhere.
- The AI found and fixed real bugs from smoke tests on real series: the
  quarantine count (46 rows vs 44 finished games), ban-only champions
  missing from the champion index, and a game-number card that could
  never fire because Game 1 was never counted.
- The human set the bar: professional studio standard, English-only
  project content, no placeholder features, and honest metrics (the model
  is framed as decision support, not a fortune teller).
- The human also decided the reshape to the UI loader contract: aggregates
  use object rows with the exact field names `docs/js/data.js` reads, so
  the demo reproduces the trained model instead of a lookalike.

## Evidence

- `pipeline/` and `tests/` (34 tests, all passing) plus `VALIDATION.md`
  with the real run numbers.
- `METHODOLOGY.md` - data, aggregates, model, Fearless rules, validation,
  and caveats, with numbers matching the actual run.
- `.junie/` - guidelines and MCP config used by Junie CLI (available, not
  run for the pipeline in this build).
- `.air/` - Air orchestration and review artefacts.
- `.idea/runConfigurations/` - PyCharm and WebStorm run configurations.
- Git history - commits show the build sequence.

## Lessons

- Verify every claim against its primary source before reporting it. Two
  browser reports once contradicted each other about a file upload; only
  a read-only check of the live page settled it. The same rule applies
  here: VALIDATION.md numbers come from the build run, not from DATA_SPEC.
- A model the demo cannot reproduce is the wrong model. Retraining the
  win-rate model in the exact symmetric form the browser uses cost a
  little test log-loss and bought exact reproducibility.
- Small fixture tests catch real bugs before a 5-minute full build does.
  The Game 1 counting bug was found by a 10-series fixture, not by the
  full 745-series run.
