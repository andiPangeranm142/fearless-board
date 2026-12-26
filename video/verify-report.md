# Demo video verification report

Date: 27 Dec 2026. The video is rendered frame by frame from live
captures of the real product at
https://andipangeranm142.github.io/fearless-board/ (Cloud9 Kia blue vs
Team Liquid Alienware red, Game 1 of 5). No static mockups, no
placeholder screens.

## Media checks

- Duration 168.07 seconds, under the 3 minute limit.
- 1920x1080, 30 fps, H.264 video, AAC stereo audio at 48 kHz,
  faststart. Full decode with ffmpeg passes with no errors.
- Narration: clone of the author voice, English, 375 words, 140.6
  words per minute across the spoken sentences. Every sentence is
  measured between 131.7 and 149.8 words per minute. No time
  stretching was used.
- Subtitles with word highlight are burned into the picture. The SRT
  file carries the same text and timing as the spoken sentences.
- Loudness: integrated -17.5 LUFS, true peak -4.4 dBTP.
- The middle frame of every one of the 20 subtitle cues was extracted
  from the rendered file and inspected one by one. Headlines, chips,
  capture panels, and subtitles are readable with no overlap.
- Transcript check with a local speech model: key numbers and names
  are heard correctly, including 63.7, minus 9.3, 156 tiles, blue
  50-19, red 40-33, and A4. Remaining transcript imperfections are
  accent-level word confusions on ban, role, and pair, with the
  burned-in subtitles carrying the exact text.

## Numbers cross-checked against the live demo

- Masthead: 1,741 games, 745 series, patches 15.1 to 16.17, 44 games
  quarantined. Step 1 of 20, Blue ban, pool 156, 0 locked.
- Next Action: Rakan 63.7 ranking points, not percent. CoreJJ 9 wins
  in 16 tracked comfort games. Team Liquid picked Rakan in 16 of 111
  games (9 wins). Strongest reply: ban Corki at 77.1 ranking points,
  charged as minus 9.3 reply lookahead. Score parts: comfort +35.1,
  pick rate +9.9, pinch +19.3, presence +8.7, reply lookahead -9.3.
- Apply the top ban: the board advances to step 2 of 20, Red ban,
  with Rakan recorded on the blue rail.
- Champion pool search "Kai" shows 3 of 156 champions: Kai'Sa,
  Maokai, Mordekaiser, with role filter chips beside the search box.
- First pick step: Wukong 42.6 ranking points, not percent, model
  shift +5.8, Blaber comfort 10 of 15, strongest reply pick Rumble,
  net pick model shift after the reply +2.2 points.
- Composition Check: Rumble with Kai'Sa went 26-15 in 41 games.
  Pair history is descriptive and carries no ranking points.
- Cloud9 Self-scout: 90-52 overall, blue side 50-19, red side 40-33.
- Prep sheet: one A4 page. Priority picks to take or deny are Rumble,
  Xin Zhao, and Renekton, and the sheet states that the most banned
  list is not the current recommendation. Next Action on the sheet:
  ban Rakan, 63.7 ranking points, not a percent.
- Series equity at the first ban: 67.6% for C9, current game 59.6%,
  later games 59.6% each, labeled in the interface as an estimate
  with unvalidated series-level accuracy.

## Honest limits stated in the video

- The ranking is a disclosed heuristic. Ranking points are not a
  percent or a probability and were not fitted to held-out outcomes.
- Bans stay outside the pick model and do not lock a champion.
- Tracked comfort is not a complete player pool.
- Pair history is descriptive only and earns no ranking points.
- Series equity has no series-level validation.

## Outside check

An outside check by maskur ramadhan passed on desktop and on a
physical phone, covering the top screen and the hamburger menu only:
https://maskurramadhan.github.io/sealedbureau-evidence-maskur-ramadhan/cloud9-mobile/
That is outside-operator evidence for those surfaces, not an adopter
or analyst endorsement. The phone scene shows the open hamburger menu
with Draft Board, Next Action, Champion Pool, Opponent DNA, How to
Win, Macro Context, and Prep Sheet.

## Tests

- Node test suite: 65 passed, 0 failed.
- Python test suite: 51 passed.
