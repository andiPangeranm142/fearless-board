# FEARLESS BOARD demo video — verification report (v2, final)

Date: 8 Dec 2026. Recorder + assembler: forza (worker). Live demo:
https://andipangeranm142.github.io/fearless-board/ (repo HEAD moved
ce5c5e8 -> 516f999 during this session; footage matches the current live site).

## Final file

- `fearless-board-demo-final.mp4`
- Duration 140.00 s (2:20), 1280x720, 25 fps, H.264 + AAC 48 kHz
- Size 14,564,527 bytes
- md5 `8a11614fa3eb84d31e919d25f6962f31`
- Video bit rate 678 kbps, audio 148 kbps, faststart
- Video-only intermediate: `fearless-board-demo-final-video-only.mp4`
  (md5 `cbc4e85d9e5e2bd8f27c86f642d87d2c`)
- v1 (140.81 s, md5 `06da5fc5d6915598aa9c4660192d6d54`) kept as
  `fearless-board-demo-final-v1.mp4`; superseded only because the S2 pick
  beats led the narration by ~6 s (see S2 note below).

## Timeline

- S1 hero 0.00-24.62 (n1 @ 0.70, 23.12 s)
- S2 draft 24.62-65.72 (n2 @ 25.12, 40.20 s)
- S3 DNA 65.72-82.46 (n3 @ 66.42, 15.60 s)
- S4 How to Win 82.46-104.46 (n4 @ 83.16, 20.56 s)
- S5 Macro 104.46-122.01 (n5 @ 105.16, 15.64 s)
- S6 Prep 122.01-140.00 (n6 @ 122.71, 16.16 s)
- Total narration 131.28 s; total video 140.00 s; under the 3-minute limit.

## QA per beat (1 frame/sec extracted, 140 frames; start/middle/end checked)

- S1 hero: PASS. Masthead fills the frame edge to edge, "FEARLESS BOARD",
  "Data: GRID LoL: 1,741 games / 745 series, patches 15.1-16.17, 15 Jan
  2025 - 13 Oct 2026. 44 games quarantined. Full pipeline aggregates
  loaded." Opponent FlyQuest (FLY), BO5, Game 3 of 5, C9 2 - FLY 1, all
  10 picks filled. Scroll to the board at ~20 s lands cleanly.
- S2 draft: PASS. Empty Game 3 board (1-1) at open; bans accumulate in the
  pool grid; win-rate bar moves on every pick (52.5% start, 62.8% after
  Pyke, 54.4% after Renekton, 45.0% after Camille, 74.3% final). Final
  hold shows "Game 3 draft complete" + "Blue 74.3% +6.0 pts" + the
  "Model accuracy on held-out completed drafts: 59.7% (blue-side-only
  baseline 54.5%)" note + "Used this game" / "Locked (Fearless)" tags.
  Splice 1 (mid-bans) and splice 2 (board-complete scroll) both join
  same-view frames; no jump in layout, no blank frame.
  - Sync fix (v1 -> v2): v1's picks led the narration by ~5.6 s (Pyke
    visual 37.0 vs word 42.6). S2 was re-recorded with a slower ban phase
    (board hold 4.0 s, bans ~2.4 s each) and re-cut so the named picks
    land on their words: Pyke click final 42.4 vs word 42.42 (0.0 s),
    Renekton 44.22 vs 45.12 (0.9 s early), Camille 45.42 vs 45.82
    (0.4 s early). All within the 1 s beat tolerance.
- S3 DNA: PASS. "OPPONENT DRAFT DNA", "Source: draft_dna.json, 113 games
  in scope", "First-pick rate 43.4% - counter-pick rate 56.6%". Most
  picked: Xin Zhao 18 / 66.7%, Ezreal 16, Rumble 16, Sion 16, Alistar 14,
  Taliyah 14 / 71.4%. Most banned: Yone 40, Varus 34, Bard 25, Gwen 25,
  Pantheon 25, Vi 25. Comfort table scrolls into view mid-scene.
- S4 How to Win: PASS. Cards "GAME 3 VS GAME 1" (48% 11/23 vs 78% 28/36,
  shift -30.0 pts, n=23, interval 29.2% to 67.0%), "DENY CORKI IN GAME 1"
  (40% 4/10 vs 54% 7/13, shift -13.8 pts), "DENY AZIR IN GAME 1" below.
  All numbers match the narration exactly.
- S5 Macro: PASS. Jungle map + "EARLY OBJECTIVE SETUP": first drake 8:06
  / 57.1%, first voidgrub 8:30 / 60.9%, first herald 15:35 / 43.5%,
  first baron 26:38 / 47.8%, "Based on n=23 games for FlyQuest in Game 3".
  Legend: Red top start 43 games. Known live-product quirk: a route dot
  overlaps the "RED" label on the map (in the real demo, not a recording
  artifact).
- S6 Prep: PASS. "C9 VS FLY - BO5 PREP SHEET", "Game 3 of 5. Series
  score: Blue 2 - 1 Red", priority bans Yone (40), Varus (34), Bard (25),
  priority picks Xin Zhao (18, 66.7%), Ezreal (16, 56.3%), Rumble (16,
  50.0%), "How to win: Game 3 vs Game 1; Deny Corki in Game 1; Deny
  Azir in Game 1", macro note (drake 8:06, 57.1%), 20 locked champions,
  "Data: GRID LoL, 1,741 games, patches 15.1-16.17. 44 games from 18
  invalid series are quarantined and excluded."

## Motion

S1 scrolls (hero to board), S2 plays the full 20-step draft live, S3 and S4
scroll between their two halves. S5 and S6 are static information holds for
their full length (narration-driven, same pattern as SIGHTLINE v4); the film
as a whole is visibly in motion at every scene change and throughout S1-S4.
No frozen-frame defect, no blank frame, no black segment (blackdetect 0).

## Audio

- Full decode clean (ffmpeg null mux, no errors).
- silencedetect (-40 dB, >= 1 s): 6 gaps, all planned scene-transition
  breaths, max 2.12 s: 23.61-25.13, 65.15-66.46, 81.86-83.21, 103.58-105.24,
  120.64-122.76, 138.69-140.01 (end tail). No unplanned silence.
- volumedetect: mean -29.1 dB, max -7.2 dB. No clipping. Level matches
  SIGHTLINE v4/v5 final mix (-29.0 dB).
- Final-mix transcription (faster-whisper small, `final-transcript.json`,
  22 segments): all 6 narration segments present, in order, complete.
  Every spoken number verified: 745, 1,741, 156, 20, 136, 1,695, 59.7%,
  54.5%, 113, 18, 85.7%, 14, 48%, 78%, 40%, 54%, 8 minutes 6 seconds,
  57%, 43. Apparent mismatches are Whisper artifacts only: "Pike" (Pyke),
  "Jin Zhao" (Xin Zhao), "Corky" (Corki), "Priority bands" (bans),
  "cloud nine X jet brains" (Cloud9 x JetBrains).

## Stale-number sweep

No tesseract available in this VM (apt has no package), so the sweep was a
visual check of ~25 frames spanning every beat start/middle/end plus both
splices and the final frame. Result: NO "Sample data", NO fixture numbers
(12 teams / 40 champions), NO Team Liquid, NO BO3. Every frame shows
FlyQuest, BO5, and the real aggregates (1,741 games / 745 series /
156 champions / 44 quarantined). The live site's copy changed once during
this session ("held-out games" -> "held-out completed drafts" in the
win-rate note); the numbers are identical and the narration wording
("held out games") is still accurate.

## Files

- `fearless-board-demo-final.mp4` (deliverable)
- `fearless-board-demo-final-video-only.mp4`
- `fearless-board-demo-final-v1.mp4` (superseded, kept for reference)
- `narration-script.md`, `narration/n1-hero.mp3` .. `n6-prep.mp3`,
  `narration/n*.txt`, `narration/transcripts-*/`, `final-transcript.json`
- `record.cjs`, `record2.cjs`, `record3.cjs`, `record-report.json`,
  `record-report-v2.json`, `record-report-v3.json`, `assemble.sh`
- `clips/` (s1-hero-v2, s2-draft-v2, s3-dna, s4-htw-v2, s5-macro-v2,
  s6-prep-v2 + v1 originals), `frames/final/` (140 frames),
  `frames/raw/`, `frames/raw2/`

## Not done (flagged for the parent)

- Repo commit of the narration script + notes was NOT done: another worker
  is actively pushing to the fearless-board repo (HEAD moved ce5c5e8 ->
  516f999 during this session). Text-only commit to `video/` in the repo
  is ready to do whenever the parent says the repo is quiet.
- YouTube upload is a browser step for the parent (see upload instructions
  in the handoff).
