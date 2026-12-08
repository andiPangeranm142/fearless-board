# FEARLESS BOARD demo video - narration script

Voice: Helio (male), English. TTS via /opt/hatch/bin/tts, voice avocado_v2:MAI_03.
All numbers verified against the live aggregates (docs/data/*.json) and the
live page probe (probe-report-v3.json, 8 Dec 2026, rebuild ee4d242). No
em-dash anywhere. v3: only Segment 2 changed (served accuracy 63.8%);
Segments 1, 3, 4, 5, 6 are word-for-word identical to v2.

## Segment 1 - Hero (n1)
Every best of five in League of Legends is a draft war. Fearless Board is the
draft command center Cloud9 would use to win it. It is built on seven hundred
forty-five pro series and one thousand seven hundred forty-one games. One
hundred fifty-six champions. And one rule changes everything: a picked
champion is gone for the rest of the series.

Numbers: 745 series, 1,741 games (meta.json series_total/games_total);
156 champions (champion_index length). Date range 15 Jan 2025 - 13 Oct 2026
is on screen in the masthead, not spoken.

## Segment 2 - Draft simulator, Game 3 (n2)
Take Game 3 of a real best of five, FlyQuest against Cloud9 Kia, from the LTA
North playoffs. Two games are played, so twenty champions are already locked,
and the pool has shrunk to one hundred thirty-six. Watch the bar move with
every pick. Pyke jumps it for Cloud9. Renekton and Camille answer straight
back for FlyQuest. The model behind the bar trained on one thousand six
hundred ninety-five clean games. On held out games it calls the winner
sixty-three point eight percent of the time, against fifty-four point five for
just picking blue side. It is decision support, not a fortune teller.

Numbers: demo highlight series 2796218, FlyQuest vs Cloud9 Kia, BO5, LTA
North Split 2 2025 Playoffs, 7 Jun 2025, patch 15.11 (series_index.json);
20 locked / 136 available (probe G3 start poolCount); 1,695 clean games
(meta.json games_clean); served accuracy 0.638, trained accuracy 0.5973,
baseline 0.5452 (model.json validation; served is the accuracy of the exact
formula the board shows, trained is with pre-game team strengths; both are
on screen in the win-rate note). The final bar value is NOT quoted: the
on-screen bar shows it (probe: 52.5% start, 74.3% end). The no-pick note
shows the clean baseline 52.6% (892 of 1,695); a partial draft shows no
validated accuracy figure of its own (it cites the 59.7% trained figure as
measured on completed drafts only).

## Segment 3 - Opponent Draft DNA (n3)
Before the draft starts, the board reads the opponent. FlyQuest played one
hundred thirteen games in this data. Xin Zhao is their most picked champion,
eighteen games. Their jungler Inspired won eighty-five point seven percent of
his fourteen games on it.

Numbers: FLY 113 games (draft_dna.json teams.340 games); Xin Zhao 18 games
(top pick, aggregated); Inspired jungle Xin Zhao n=14, win rate 0.857
(comfort list). All visible on screen in the DNA section (probe).

## Segment 4 - How to Win (n4)
That fingerprint becomes a plan. In Game 3, FlyQuest wins only forty-eight
percent of the time, down from seventy-eight percent in Game 1. The pool
shrink hurts them. Deny Corki in Game 1, and their Game 3 win rate falls to
forty percent, from fifty-four when it stays open. Every card shows its
sample size.

Numbers: FLY Game 3 vs Game 1 card, n=23: 48% (11/23) vs 78% (28/36)
(how_to_win.json); Deny Corki card: 40% (4/10) vs 54% (7/13). Both visible
on screen in the How to Win section (probe).

## Segment 5 - Macro Context (n5)
The macro panel shows how FlyQuest opens the map. Their first drake comes at
a median of eight minutes six seconds, and they secure fifty-seven percent of
first drakes. Their jungler favors a top side start, forty-three games on red
side alone.

Numbers: FLY Game 3 objectives (objectives.json teams.340 by_game.3):
first drake median 485.5s (8:06 on screen), secure rate 0.571, n=23;
jungle archetypes: Red top start 43 games (jungle_routes.json). All visible
on screen in the Macro section (probe).

## Segment 6 - Prep sheet (n6)
It all lands on one page. Priority bans, priority picks, how to win, and the
macro note. Print it and walk into Game 3 knowing exactly which picks are
left. Fearless Board. Built for the Cloud9 x JetBrains Hackathon, Category 2.

Numbers: none. The prep sheet on screen shows Game 3 of 5, score Blue 2-1,
priority bans Yone/Varus/Bard, priority picks Xin Zhao/Ezreal/Rumble, the
three How to Win titles, the drake macro note, and the 20 locked champions
(probe prepSheet).
