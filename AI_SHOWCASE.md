# AI SHOWCASE — Best AI-Powered Workflow Story

> Skeleton. The full workflow story is filled in as the build progresses.
> This document is the entry's submission for the Bonus Prize: Best
> AI-Powered Workflow Story.

## The workflow

FEARLESS BOARD was built with an AI-first workflow orchestrated across
JetBrains tools:

- **Junie CLI (primary builder):** headless tasks built the draft pipeline,
  the win-rate model, and the draft board app. Guidelines live in
  `.junie/guidelines.md`; every Junie task and review is traceable in the
  repository.
- **JetBrains Air (orchestration and review):** cross-agent review between
  the model work and the UI work; review artefacts live in `.air/`.
- **PyCharm:** Python pipeline and model development, with run
  configurations in `.idea/runConfigurations/`.
- **WebStorm:** draft board UI development.

## What the AI did, and what the human decided

- (To be filled: task log — which parts Junie built autonomously, which
  decisions the human made, and where human review changed the AI output.)

## Evidence

- `.junie/` — guidelines and MCP config used by Junie CLI.
- `.air/` — Air orchestration and review artefacts.
- `.idea/runConfigurations/` — PyCharm and WebStorm run configurations.
- Git history — commits show the build sequence.

## Lessons

- (To be filled: what worked, what failed, and what the workflow taught us
  about building a data-driven draft tool with AI.)
