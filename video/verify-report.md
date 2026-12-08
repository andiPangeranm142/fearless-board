# FEARLESS BOARD demo video — verification report (v3, final)

Date: 8 Dec 2026. Recorder + assembler: forza (worker). Live demo:
https://andipangeranm142.github.io/fearless-board/ (rebuild commit ee4d242;
footage matches the current live site, verified by probe-report-v3.json).
v3 exists because rebuild ee4d242 changed the numbers the board shows;
v2's footage and narration quoted the old ones.

## What changed in the rebuild (ee4d242, verified live)

- Baseline (no-pick note): 52.6% (892 of 1,695 clean games), was 52.85%
  (919 of 1,739). The no-pick note now reads in full: "No picks yet. With
  no picks the model estimate is 52.5% from the blue-side edge plus team
  strength (C9 vs FLY). The observed blue-side win rate across 1,695 clean
  games is 52.6% (892 of 1,695)."
- Served accuracy: 0.638 (log-loss 0.641, Brier 0.225, n_test 442) is now
  the accuracy the board displays on a completed draft. Trained accuracy
  stays 0.5973. The completed-draft note now reads: "Model accuracy on
  held-out completed drafts: 63.8% (served pipeline; 59.7% with trained
  features) (blue-side-only baseline 54.5%)." Baseline test-set blue-only
  accuracy verified from model.json validation.baseline_accuracy_blue_only
  = 0.5452, so 54.5% in the narration is correct.
- A partial draft shows no validated accuracy of its own; its note reads:
  "This partial draft has no validated accuracy: the 59.7% figure was
  measured on held-out completed drafts only." (The task brief said the
  partial note shows no accuracy number at all; the live code does cite
  the 59.7% trained figure in that sentence. The narration does not quote
  59.7% anywhere.)
- Bar win-rate values are UNCHANGED (model weights identical): start
  52.5%, Pyke 62.8%, Renekton 54.4%, Camille 45.0%, final 74.3%.
- S3 DNA, S4 How to Win, S6 Prep numbers are UNCHANGED (verified live in
  probe-report-v3.json and by frame comparison against the v2 clips).
- S5 Macro numbers are UNCHANGED, but the jungle-route legend now carries
  a text description per route ("Path: starts ... at 0s, passes ... around
  90s, ends ... at 210s."), which makes the legend block much taller and
  pushes every section below it down (page scrollHeight 6696 -> 7069;
  dna top 2965 -> 3079, htw 4131 -> 4246, macro 5056 -> 5356,
  prep 5897 -> 6270).

## Re-record vs reuse decision (frame-compared v2 clips vs new live UI)

- S1 hero: REUSED (s1-hero-v2.webm). The win-rate note is never readable
  in any S1 frame (t=20/22/24 show the draft board only); the masthead
  (1,741 games / 745 series / 44 quarantined) is unchanged.
- S2 draft: RE-RECORDED (s2-draft-v3.webm). New notes + new n2 narration.
- S3 DNA: RE-RECORDED (s3-dna-v3.webm). The DNA tables are identical, but
  the clip opens on the pool-count line (now carries the pool-disclosure
  sentence) and the DNA source line gained "(113 with complete ban data)".
- S4 How to Win: RE-RECORDED (s4-htw-v3b.webm). The cards are identical,
  but the v2 clip opens on the win-rate panel showing the stale note
  "Model accuracy on held-out completed drafts: 59.7% ..." for ~1.3 s
  (the v2 report never sampled that opening). The v3 clip opens directly
  on the HTW section.
- S5 Macro: RE-RECORDED (s5-macro-v3b.webm). The map + objective table
  are identical and the legend never enters the v2 clip's framing, BUT
  the v2 clip opens on the win-rate panel showing the stale 59.7% note
  for its first ~1-2 s (same defect as S4/S6). The v3 clip opens on the
  macro section itself. The new legend text is below the S5 framing in
  both versions and never appears on screen.
- S6 Prep: RE-RECORDED (s6-prep-v3b.webm). The prep sheet is identical,
  but the v2 clip opens on the stale 59.7% note AND shows the old short
  jungle legend ("Blue, bot start - 8 games" etc.) above the sheet for
  the whole scene. The v3 clip shows the new long legend tail at the top.
- Round-4 S4/S5/S6 clips were too short for their scene slots (clean
  content 18.84/14.27/14.15 s vs 22.00/17.55/17.99 s needed, because the
  trims must start after the fast-played setup); they were re-recorded
  in round 5 with longer holds (s4-htw-v3b, s5-macro-v3b, s6-prep-v3b).
  The short round-4 files are kept in clips/ for reference.

## Final file

- `fearless-board-demo-final.mp4`
- Duration 140.00 s (2:20), 1280x720, 25 fps, H.264 + AAC 48 kHz
- Size 15,202,938 bytes, bit rate 868,739 bps
- md5 `3e234645e5c9bf41f0cee483a5aa220b`
- Video-only intermediate: `fearless-board-demo-final-video-only.mp4`
  (md5 `ac298bfdcdb0ddbf72c974b4e296db76`)
- v2 (140.00 s, md5 `8a11614fa3eb84d31e919d25f6962f31`) kept as
  `fearless-board-demo-final-v2.mp4` (+ `-v2-video-only.mp4`); v1 kept as
  `fearless-board-demo-final-v1.mp4`.

## Timeline

- S1 hero 0.00-24.62 (n1 @ 0.70, 23.12 s)
- S2 draft 24.62-65.72 (n2 @ 25.12, 39.40 s, was 40.20 s)
- S3 DNA 65.72-82.46 (n3 @ 66.42, 15.60 s)
- S4 How to Win 82.46-104.46 (n4 @ 83.16, 20.56 s)
- S5 Macro 104.46-122.01 (n5 @ 105.16, 15.64 s)
- S6 Prep 122.01-140.00 (n6 @ 122.71, 16.16 s)
- Total narration 130.48 s; total video 140.00 s; under the 3-minute limit.

## Narration n2 (new)

Only n2 changed. New take: /opt/hatch/bin/tts, voice avocado_v2:MAI_03,
speed 100, 39.40 s, mean -21.6 dB / max -1.5 dB (old n2: 40.20 s,
-21.7/-1.3 dB). Raw kept as narration/n2-draft-v3-raw.mp3; old take kept
as narration/n2-draft-v2.mp3. Note: re-encoding the TTS mp3 costs
~0.5 dB of measured level (32k default bitrate in the first attempt
cost more); the shipped file was encoded from WAV at 128k to land the
level. Whisper word times (transcripts-n2-draft-v3.json): Pyke 16.56,
Renekton 18.50, Camille 19.28 (relative to n2 start).

## QA per beat (1 frame/sec extracted, 140 frames; start/middle/end checked)

- S1 hero: PASS. Masthead fills the frame edge to edge, "FEARLESS BOARD",
  "Data: GRID LoL: 1,741 games / 745 series, patches 15.1-16.17, 15 Jan
  2025 - 13 Oct 2026. 44 games quarantined. Full pipeline aggregates
  loaded." Opponent FlyQuest (FLY), BO5, Game 3 of 5, C9 2 - FLY 1, all
  10 picks filled. Scroll to the board at ~20 s lands cleanly.
- S2 draft: PASS. Empty Game 3 board (1-1) at open; bans accumulate in
  the pool grid; win-rate bar moves on every pick (52.5% start, 62.8%
  after Pyke, 54.4% after Renekton, 45.0% after Camille, 74.3% final).
  The no-pick note reads 52.6% (892 of 1,695); the partial-draft note
  cites the 59.7% trained figure as completed-drafts-only; the final
  hold shows "Game 3 draft complete" + "Blue 74.3% +6.0 pts" + the new
  "Model accuracy on held-out completed drafts: 63.8% (served pipeline;
  59.7% with trained features) (blue-side-only baseline 54.5%)" note.
  Splice 1 (mid-bans, final ~31.5) joins two pool-view frames, no blank
  frame. Splice 2 (final ~63.8) is a harder cut than v2's: it jumps from
  the completed-board view (scrollY 150) to the final-bar view
  (scrollY 950); both sides are clean static frames, no blank frame,
  reads as an edit beat as the narration concludes.
  - Sync (measured from the FINAL file by bar-edge scan at 10 fps):
    Pyke bar jump 41.55 vs word start 41.68 (-0.13 s), Renekton 43.25
    vs word 43.62 (-0.37 s), Camille 44.75 vs word 44.40 (+0.35 s).
    All within the 1 s beat tolerance, all within 0.4 s.
- S3 DNA: PASS. "OPPONENT DRAFT DNA", "Source: draft_dna.json, 113 games
  in scope (113 with complete ban data)", "First-pick rate 43.4% -
  counter-pick rate 56.6%". Most picked: Xin Zhao 18 / 66.7%, Ezreal 16,
  Rumble 16, Sion 16, Alistar 14, Taliyah 14 / 71.4%. Most banned:
  Yone 40 / 35.4%, Varus 34 / 30.1%, Bard 25, Gwen 25, Pantheon 25,
  Vi 25. Comfort table scrolls into view mid-scene (Inspired Xin Zhao
  14 / 85.7%). The new pool-disclosure sentence and pool-note paragraph
  are visible at the scene opening, current.
- S4 How to Win: PASS. Cards "GAME 3 VS GAME 1" (48% 11/23 vs 78% 28/36,
  shift -30.0 pts, n=23, interval 29.2% to 67.0%), "DENY CORKI IN GAME 1"
  (40% 4/10 vs 54% 7/13, shift -13.8 pts), "DENY AZIR IN GAME 1" below.
  All numbers match the narration exactly. The scene opens directly on
  the HTW section; no win-rate note appears anywhere in S4.
- S5 Macro: PASS. Jungle map + "EARLY OBJECTIVE SETUP": first drake 8:06
  / 57.1%, first voidgrub 8:30 / 60.9%, first herald 15:35 / 43.5%,
  first baron 26:38 / 47.8%, "Based on n=23 games for FlyQuest in Game 3".
  The scene opens on the HTW tail and scrolls to the map by ~t=107. The
  long legend text never enters this scene's framing. Known live-product
  quirk: a route dot overlaps the "RED" label on the map (in the real
  demo, not a recording artifact).
- S6 Prep: PASS. "C9 VS FLY - BO5 PREP SHEET", "Game 3 of 5. Series
  score: Blue 2 - 1 Red", priority bans Yone (40), Varus (34), Bard (25),
  priority picks Xin Zhao (18, 66.7%), Ezreal (16, 56.3%), Rumble (16,
  50.0%), "How to win: Game 3 vs Game 1; Deny Corki in Game 1; Deny
  Azir in Game 1", macro note (drake 8:06, 57.1%), 20 locked champions,
  "Data: GRID LoL, 1,741 games, patches 15.1-16.17. 44 games from 18
  invalid series are quarantined and excluded." The new long legend tail
  is visible at the top of the frame, current.

## Motion

S1 scrolls (hero to board), S2 plays the full 20-step draft live, S3 and S4
scroll between their two halves, S5 scrolls into the macro section at its
opening. S5 and S6 are static information holds for the rest of their
length (narration-driven, same pattern as v2 and SIGHTLINE v4/v5); the film
as a whole is visibly in motion at every scene change and throughout S1-S4.
No frozen-frame defect, no blank frame, no black segment (blackdetect 0 at
default d=2.0 AND at sensitive d=0.1/pix_th=0.10 AND pix_th=0.05).

## Audio

- Full decode clean (ffmpeg null mux, no errors).
- silencedetect (-40 dB, >= 1 s): 6 gaps, all planned scene-transition
  breaths, max 2.12 s: 23.61-25.16, 64.38-66.46, 81.86-83.21, 103.58-105.24,
  120.64-122.76, 138.69-140.01 (end tail). No unplanned silence. (The
  S2->S3 gap starts 0.77 s earlier than v2 because n2 is 0.8 s shorter.)
- volumedetect: mean -29.1 dB, max -7.2 dB. No clipping. Level matches
  v2 (-29.1 dB) and SIGHTLINE v4/v5 (-29.0 dB).
- Final-mix transcription (faster-whisper small, `final-transcript-v3.json`,
  17 segments): all 6 narration segments present, in order, complete.
  Every spoken number verified: 745, 1,741, 156, 20, 136, 1,695, 63.8%,
  54.5%, 113, 18, 85.7%, 14, 48%, 78%, 40%, 54%, 8 minutes 6 seconds,
  57%, 43. No "59.7%" is spoken anywhere in the final mix. Apparent
  mismatches are Whisper artifacts only: "Pike" (Pyke), "Corky" (Corki),
  "Priority bands" (bans), "Cloud9X JetBrains" (Cloud9 x JetBrains).

## Stale-number sweep

Visual check of 24 frames spanning every beat start/middle/end, both
splices, and the final frame. Result: NO "52.8%", NO "919", NO "Sample
data", NO fixture numbers (12 teams / 40 champions), NO Team Liquid,
NO BO3. "59.7%" appears ONLY where the live board itself shows it: the
partial-draft note (as the completed-drafts-only trained figure) and the
completed-draft note in parentheses after the 63.8% served figure; it
never appears as the main accuracy. "52.6% (892 of 1,695)" appears in
the no-pick note (current). Every frame shows FlyQuest, BO5, and the
real aggregates (1,741 games / 745 series / 156 champions /
44 quarantined).

## Files

- `fearless-board-demo-final.mp4` (deliverable, v3)
- `fearless-board-demo-final-video-only.mp4`
- `fearless-board-demo-final-v2.mp4` + `-v2-video-only.mp4` (superseded)
- `fearless-board-demo-final-v1.mp4` + `-v1-video-only.mp4`
- `narration-script.md`, `narration/n1-hero.mp3`, `narration/n2-draft.mp3`
  (v3) + `n2-draft-v2.mp3` + `n2-draft-v3-raw.mp3`, `n3-dna.mp3`,
  `n4-htw.mp3`, `n5-macro.mp3`, `n6-prep.mp3`, `narration/n2-draft.txt`,
  `narration/transcripts-n2-draft-v3.json`, `final-transcript-v3.json`
- `record4.cjs`, `record5.cjs`, `record-report-v4.json`,
  `record-report-v5.json`, `probe-v3.cjs`, `probe-report-v3.json`,
  `shot-v3.cjs`, `assemble-v3.sh`, `assemble.sh` (v2)
- `clips/` (s1-hero-v2 [reused], s2-draft-v3, s3-dna-v3, s4-htw-v3b,
  s5-macro-v3b, s6-prep-v3b + v2 originals + short round-4 s4/s5/s6),
  `frames/final-v3/` (140 frames)

## Not done (flagged for the parent)

- YouTube upload is a browser step for the parent (see upload instructions
  in the handoff). The repo text commit (narration-script.md +
  verify-report.md in the repo's video/) was made during this session;
  NOT pushed (push is the parent's call).
