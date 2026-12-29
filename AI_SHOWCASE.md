# AI SHOWCASE: Best AI-Powered Workflow Story

> This document is the entry's submission for the Bonus Prize: Best
> AI-Powered Workflow Story. It records what the AI actually did, honestly:
> Junie was available for this build but was not used to build the data
> pipeline as a whole. The pipeline was built by the Muse agent (forza)
> directly from DATA_SPEC, with the human reviewing each decision. Junie
> later implemented one narrow temporal-evaluation guard, described below.
> Junie WAS used on
> 8 December 2026 for two independent code reviews of the finished build,
> and on 19 December 2026 for a focused review of the decision panel:
> the pipeline review found 20 findings (3 High, 12 Medium, 5 Low) and the
> frontend review found 20 findings (6 High, 11 Medium, 3 Low). The safe
> fixes are listed below; the rest are recorded as follow-ups in the review
> reports.

## The workflow

FEARLESS BOARD was built with an AI-first workflow:

- **Muse agent (pipeline builder):** read DATA_SPEC end to end, then built
  the streaming Python pipeline (`pipeline/`), the win-rate model, the
  validation checks, and the methodology docs. Every claim in the docs was
  verified against the real run numbers before it was written.
- **JetBrains scaffolding in this repo:** `.junie/guidelines.md` (Junie
  guidelines and MCP config) and `.idea/runConfigurations/` (PyCharm and
  WebStorm run configurations) are part of the repo setup. JetBrains Air
  was not used in this build, so there are no Air artefacts. Junie itself
  was not run for the original pipeline build; its later implementation
  task was limited to the evaluation guard below.
- **JetBrains Junie (decision panel reviewer, 19 Dec 2026):** Junie CLI
  reviewed the Next Action and Pool Pinch implementation, reproduced eight
  findings with probes, and wrote `.junie/reviews/decision-2026-12-19.md`.
  The material fixes were applied before delivery: shipped deny cards now
  normalize champion names to IDs and are used only for a Game 1 pick that
  locks tracked comfort, never for a ban; series equity carries an explicit
  unvalidated-series caveat; applying a recommendation restores keyboard
  focus; the pinch table and prep sheet name the team perspective; completed
  draft messages match the recorded state; and the completed-draft test now
  plays all 20 steps.
- **JetBrains Junie (code reviewer, 8 Dec 2026):** after the build was
  complete, Junie CLI reviewed the pipeline (`pipeline/*.py`,
  `VALIDATION.md`, `METHODOLOGY.md`) and the frontend (`docs/js/*.js`,
  `docs/css/*`, `docs/index.html`) in two separate sessions on the
  built-in AI Ultimate model. Each review reproduced its findings with
  synthetic probes before writing them up. The reports are committed at
  `.junie/reviews/pipeline-2026-12-08.md` and
  `.junie/reviews/frontend-2026-12-08.md`.
- **JetBrains Junie (reply and composition reviewer, 25 Dec 2026):** Junie
  CLI reviewed the two-ply reply check, composition check, Cloud9
  self-scout, series plan, and the pair-term validation experiment,
  reproduced ten findings with probes (5 Medium, 5 Low, one of them
  pre-existing), and wrote
  `.junie/reviews/reply-composition-2026-12-25.md`. It edited no
  application file. The fixes are listed below.
- **JetBrains Junie (temporal evaluation guard implementer, 30 Dec 2026):**
  Problem: the primary trained result (59.7% on time-held-out completed
  drafts, 54.5% blue-side baseline) could be confused with the 63.8%
  retrospective served-formula replay using full-season team strength.
  Task: implement one measurable guard, not a redesign or metric change.
  Findings: split membership was derived from timestamp strings, overlap
  was not rejected at the model boundary, and the served note did not
  begin with the retrospective label. Diff: Junie added
  `validate_evaluation_split` in `pipeline/model.py`, integrated it in
  `pipeline/aggregate.py`, and added regression tests in
  `tests/test_evaluation_guard.py` and `tests/test_aggregates.py` for
  valid splits, leakage, overlap, timezone ordering, and mislabeled
  replay metadata. Tests: Python suite 67 passed. Shipped result: the
  guard runs before training and the served note now starts
  "Retrospective replay with full-season team strength". Model numbers
  and shipped aggregates did not change. JetBrains Air was not used.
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

## What Junie found, and what was fixed

Pipeline review (20 findings: 3 High, 12 Medium, 5 Low):

- Fixed: a valid concatenated zstd stream failed when a frame ended
  exactly at the 32 KiB read boundary; the reader now always switches to
  a fresh decompressor after a completed frame.
- Fixed: overflowed numbers (`1e9999`, parsed as `inf`) and invalid UTF-8
  are now rejected as integrity errors naming the file and line.
- Fixed: a failed series no longer passes the build silently; series
  failures now make `build.py` exit non-zero.
- Documented: the streaming contract (callers must exhaust the iterator
  before trusting records, because final-frame integrity is only known
  at exhaustion).
- Recorded as follow-ups, not fixed here: train/serve team-strength skew,
  quarantine ignoring `session_valid`, same-ID remakes merged across
  feeds, missing drafts and winners counted clean, winner events
  attributed to the wrong game, duplicate game numbers hidden by the
  Fearless check, quarantined data leaking into the meta aggregates,
  missing bans shown as absent, pick/ban cell counts that are occurrence
  counts rather than exposure, and the jungler resolver guessing when
  no shared ADC bucket exists. These need a pipeline rebuild or a
  methodology change, so they stay in the review report.
- 8 Dec 2026 rebuild: the three material findings were fixed by a full
  rebuild (baseline now clean-only 892/1,695 = 52.6%, roster Fearless
  check clean-only 555/1,517, complete-ban denominators per cell, exact
  retrospective served-formula replay measured at 0.638, with the primary 59.7% trained figure first and no accuracy claim on partial drafts). The remaining findings
  (#6, #7, #8, #9, #10, #13, #15, #16, #18) were measured at zero
  impact on shipped numbers and are documented as known limitations
  in `METHODOLOGY.md` with the evidence.
- Already fixed before the review landed: the model champion weights
  were re-keyed by GRID champion id, so the browser draft now moves the
  displayed win rate (the review was written against the pre-fix code).

Frontend review (20 findings: 6 High, 11 Medium, 3 Low):

- Fixed: champions locked by Fearless stay out of the pool for bans and
  picks alike in later games, tagged Locked (Fearless) on every step;
  bans themselves never lock, so a champion banned in an earlier game is
  free again in the next game.
- Fixed: filtered Draft DNA rates now divide by the games in scope
  (Game 1 blue for Team Liquid: 28 games, Rumble 8 picks shown as 28.6%,
  not 7.2%); tendency and comfort rows are labelled all-games.
- Fixed: objective quartiles now render the real p25/p75 values from
  `objectives.json` instead of fixed offsets from the median; missing
  values render as "n/a" instead of "NaN:NaN" or "0.0%".
- Fixed: `fmtTime` rounds total seconds first, so 1559.5 s renders
  "26:00", never "25:60".
- Fixed: `nextGame` validates the winner and all preconditions before
  mutating anything, and `seriesOver` is false while the final game is
  undecided.
- Fixed: honest labels. The "95% calibration band" is now the largest
  held-out decile calibration error (not a 95% prediction interval);
  accuracy is qualified as measured on completed drafts; the model
  description now says shared champion weights plus team strength with
  no patch feature; the no-pick note no longer claims the 52.8% blue-side
  baseline is the starting estimate.
- Fixed: How to Win intervals are labelled as the denied-group rate
  interval and shown with both group sizes.
- Recorded as follow-ups, not fixed here: keyboard focus loss after
  draft actions, pool limited to observed
  champions, context changes discarding unsaved work, saved-state
  validation, screen-reader announcements, jungle route text
  equivalents, contrast ratios, and the mobile layout order. These stay
  in the review report.
- 8 Dec 2026 rebuild: all of the above were fixed except per-game side
  selection (#10, recorded as a known limitation in `METHODOLOGY.md`
  rather than half-built). 10 Dec 2026: the per-game side selector was
  built (Swap sides per game, wins credited to the team, sides frozen
  once a game has a winner), so #10 is fixed as well: keyboard focus survives every draft action
  and lands on a stable control at draft completion; context changes
  confirm before discarding an unsaved draft; scenarios are validated
  before restore and never replace a valid draft; pool results and
  empty states are announced via live regions with lock reasons in
  accessible names; How to Win fallback cards name their real game;
  the pool discloses its 156 observed champions; jungle routes carry
  text descriptions; focus outline and secondary text meet WCAG
  (5.6:1 and 5.9:1); and a compact step indicator sits next to the
  pool on 390px screens.

Every fix above shipped with a reproduction test first.

The 25 December review of the reply check and composition features found
five Medium and five Low issues, and all ten were fixed with regression
tests: the reply beam is now exact for the shown five instead of a fixed
top twelve that could omit a higher-scoring candidate; cross-team pair
history pools both side orientations instead of silently halving samples
(the pair experiment was rerun with the pooled definition and still
rejects pair terms, including under the served formula, 18 of 18
configurations worse); Game 1 deny targets carry a status so a banned,
already picked, or historical target no longer reads as actionable; the
printed prep sheet names the intervening snake action and the reply
assumption; a completed swapped draft labels series equity for the team
it was calculated for (a pre-existing bug the review caught); the pair
experiment names its trained-feature baseline and reports the served
replay separately; inexact split records render as unavailable instead
of fractional wins; the final-game pool projection stops once the series
is decided; pair construction has deterministic fixture tests; and the
reply simulations run a light scorer with cached indexes so the exact
beam stays interactive. The suite is now 67 Python tests and 65
JavaScript tests, all passing.

## Evidence

- `pipeline/` and `tests/` (67 Python tests and 65 JavaScript tests, all
  passing) plus `VALIDATION.md` with the real run numbers and
  `pipeline/pair_validation.py`, the reproducible held-out experiment
  that rejected pair synergy and counter terms.
- `.junie/reviews/pipeline-2026-12-08.md` (20 findings),
  `.junie/reviews/frontend-2026-12-08.md` (20 findings),
  `.junie/reviews/decision-2026-12-19.md` (8 findings), and
  `.junie/reviews/reply-composition-2026-12-25.md` (10 findings): Junie
  review reports with severity, file and line for every finding.
- `METHODOLOGY.md` - data, aggregates, model, Fearless rules, validation,
  and caveats, with numbers matching the actual run.
- `.junie/` - guidelines and MCP config used by Junie CLI.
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
