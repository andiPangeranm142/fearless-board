# FEARLESS BOARD design proposals

Three directions were written before any code changed. Each differs from
the others and from the recent projects (Still Valid cool porcelain
sealed letter with burgundy seal, Gate transit porcelain with signal
green, Obsidian Pendopo aubergine and gold, SIGHTLINE dark ink-black
theatre with coral-red) on at least three axes: palette family, motif,
layout model, type treatment, and motion. The old FEARLESS identity
(warm paper ledger, cream and brown, gold rules) is retired in all
three. Brown is not used anywhere.

Reference lessons applied, without copying identity, fonts, or copy:

- Figma DESIGN.md (awesome-design-md): a strict monochrome frame
  interrupted by saturated color blocks; tokens named by role
  (canvas, ink, hairline, block, accent); pill CTAs; display type at
  line-height 1.0 against small labels. Lesson: one disciplined frame,
  color spent in blocks that mean something, never as decoration.
- Framer DESIGN.md: oversized display type with tight tracking,
  one accent reserved for selection states, surfaces stepped in
  three tones, hairlines instead of borders everywhere. Lesson:
  selection and current-step state get exactly one reserved color.
- Spotify DESIGN.md: content carries the color while the frame
  recedes; one functional accent; uppercase micro labels with wide
  tracking; heavy physical shadows on elevated objects. Lesson:
  champion tiles and the board are the color, the frame stays quiet,
  elevation is physical, not glassy.

uiuxpro CSV rows used (data/ in uiuxpro-ui-ux-pro-max):

- styles.csv No. 6 Vibrant & Block-based: bold block layout, large
  type 32px+, high contrast, best for gaming and entertainment,
  mobile-friendly high. Its 4 to 6 color spread was rejected; one
  saturated family plus one accent is stricter and reads faster.
- styles.csv No. 1 Minimalism & Swiss Style: grid discipline, clear
  type hierarchy, single primary accent, contrast and focus rules.
- styles.csv No. 15 Motion-Driven: transform-based motion,
  prefers-reduced-motion respected, 300 to 400ms transitions.
- colors.csv No. 12 Gaming: neon purple primary #7C3AED family.
  Adapted to a light arena instead of its dark canvas, because the
  board must stay readable next to a bright stage screen and in print.
- typography.csv No. 49 Sports/Fitness: Barlow Condensed display
  with a clean sans body, condensed for impact headlines. The repo
  already self-hosts Barlow Condensed and Inter, so this pairing is
  free and needs no external request.
- ux-guidelines.csv No. 36 contrast 4.5:1, No. 22 touch target
  44pt, No. 23 touch spacing 8px, No. 28 visible focus, No. 9
  reduced motion, No. 69 no horizontal scroll, No. 71 tables scroll
  inside their wrapper on mobile.

## Proposal A: Draft arena floodlight

Concept: the draft happens under arena floodlights on a pale court.
The pick and ban rail is the hero object, laid out like the painted
lines of a playing surface, and every locked champion is a physical
tile that has slid into place.

- Layout: giant one-word display FEARLESS across the top with micro
  labels pinned to the edges (event, category, data scope). Below it
  the board is a wide horizontal arena: blue rail, centre draft-order
  spine, red rail. Next Action is a row of large physical cards, the
  first one oversized. Champion pool is a field of chunky tiles.
  Sections below are full-width bands separated by court lines, not
  a card grid.
- Palette by role: pale violet-tinted court surface, deep violet ink,
  one saturated violet family for state (current step, selection,
  primary action), acid lime spent only on the single recommended
  action and the live win-rate edge, blue and red kept strictly for
  side identity in deep saturated tones.
- Typography: Barlow Condensed 700 at poster scale for FEARLESS,
  champion names, and scores; Inter for body and data; uppercase
  micro labels with wide tracking at panel edges.
- Navigation: slim top bar with hamburger opening a full-height
  violet sheet listing Board, Next Action, Pool, DNA, How to Win,
  Macro, Prep Sheet. Desktop shows the same links inline.
- CTA: one lime Apply button per action card, verb-first; board
  controls are quiet outlined keys with 44px targets.
- Motion: tiles and cards slide and settle with a short physical
  ease; the current-step slot pulses its outline once per step
  change; section bands reveal on scroll. All transform and opacity,
  all off under prefers-reduced-motion.
- Mobile risk: the three-column board must stack without losing the
  draft-order spine; pool tiles must stay tappable at 390px; giant
  display type must not push the board below the fold too far.
  Mitigation: timeline becomes a horizontal scroll rail on mobile,
  tiles are min 104px wide, display scales with clamp.

## Proposal B: Broadcast lower-third

Concept: the page is a live broadcast graphic package. Everything is
a lower-third strap, a score bug, or a ticker, as if the draft were
on air.

- Layout: black straps with angled cuts, a persistent score bug in
  the corner, ticker of locked champions along the bottom edge,
  sections as full-bleed straps sliding in from alternating sides.
- Palette by role: near-black straps, white type, broadcast cyan for
  blue side, hot magenta for red side, yellow only for the clock.
- Typography: Barlow Condensed italic-leaning straps, tabular score
  numerals, tiny uppercase strap labels.
- Navigation: channel-style tab strap under the header.
- CTA: angled strap buttons with a chevron.
- Motion: straps wipe in, ticker crawls, score bug flips.
- Mobile risk: angled cuts waste width at 390px, ticker competes
  with reading, dark straps everywhere hurt the print prep sheet and
  long evidence text. Strong on air, weak as a working tool a coach
  reads for twenty minutes. Rejected as the main direction; its
  score-bug idea is borrowed as the win-rate strip treatment.

## Proposal C: Champion trading-card table

Concept: champions are collectible cards on a felt table. Picks fan
out like a hand of cards, bans sit face down, the pool is a binder.

- Layout: two fanned hands facing each other across a centre line,
  pool as binder pages with card pockets, Next Action as three cards
  offered face up.
- Palette by role: deep teal felt, ivory card stock, foil violet for
  rare comfort picks, red wax for bans.
- Typography: condensed card names, small caps card text, serif
  numerals for scores.
- Navigation: binder tabs on the side edge.
- CTA: card-shaped buttons that lift on hover.
- Motion: cards deal in with rotation, hover lift and tilt.
- Mobile risk: fanned hands need width the phone does not have;
  rotation hurts tap accuracy and text legibility; felt plus ivory
  drifts back toward the retired warm ledger. Rejected; its physical
  tile idea survives in Proposal A without the fan.

## Decision

Proposal A, draft arena floodlight, is the strongest. It is the only
one that makes the board itself the hero object on both phone and
desktop, keeps evidence text readable for a full draft, prints
cleanly, and is furthest from the recent projects: light violet court
against Still Valid cool porcelain and burgundy, a horizontal rail
against Gate transit signage, flat physical tiles against Obsidian
Pendopo glass and gold, and a bright arena against SIGHTLINE dark
theatre. Borrowed from the losers: the broadcast score-bug treatment
for the win-rate strip (B) and physical lift on champion tiles (C),
both restated in arena language.
