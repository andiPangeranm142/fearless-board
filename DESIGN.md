# FEARLESS BOARD design system

Direction: draft arena floodlight. The draft is played on a pale
violet court under floodlights. The pick and ban rail is the hero
object. Locked champions are physical tiles. One saturated violet
family carries state, acid lime is spent only on the single
recommended action and the live edge. See DESIGN-PROPOSALS.md for the
three directions considered and why this one won.

## Tokens by role

- Court: `--court` #f1eefc pale violet field, `--court-2` #e4def8
  recessed bands, `--tile` #ffffff raised tile surface.
- Ink: `--ink` #1d1145 deep violet ink for text, `--ink-2` #463a75
  secondary text, `--ink-3` #5d4f92 micro labels. All pass 4.5:1 on
  court and tile.
- State violet: `--violet` #5b21b6 primary state and selection,
  `--violet-deep` #3b0f7a pressed and header band, `--violet-soft`
  #ddd0fb current-step wash.
- Accent: `--lime` #b6e61e recommended action fill with `--ink` text,
  `--lime-deep` #4d6b00 lime used as text on light surfaces.
- Sides: `--blue` #1d4ed8 and `--blue-soft` #dbe7fd, `--red`
  #b91c1c and `--red-soft` #fbe3e3. Side color means side, nothing
  else.
- Lines: `--line` #cfc4ef court lines, `--line-strong` #a48fe0.
- Status: `--ok` #166534, `--warn` #92400e, severity washes keep
  their meaning and always pair color with a text label.

## Typography

- Display: Barlow Condensed 600/700, uppercase, line-height 0.95 to
  1.05. FEARLESS at clamp(64px, 14vw, 168px). Section heads 34 to
  44px. Champion names 20 to 28px. Scores tabular.
- Body and data: Inter 400/500/600/700, 15px base, 1.55 line-height.
  Data numerals always tabular.
- Micro labels: Inter 700, 11px, uppercase, 0.16em tracking, pinned
  to panel edges. Never below 11px, never the only carrier of meaning.
- Fonts are self-hosted in docs/fonts. No external requests.

## Space, shape, elevation

- Spacing scale 4, 8, 12, 16, 24, 40, 64. Section bands separated by
  64px and a court line. Content max width 1240px.
- Radius: tiles 10px, cards 14px, pills full. Sharp court lines,
  soft physical objects.
- Elevation is physical: tiles cast a short violet-tinted shadow
  (0 2px 0 line, 0 10px 24px rgba(59,15,122,0.14)). No glass, no
  blur panels, no gradient text. The court background is layered:
  faint arena lines, a centre circle arc, fine grain, floodlight
  wash from the top corners, all pure CSS.

## Components

- Header band: deep violet, giant FEARLESS, BOARD as outlined
  companion word, micro labels at the edges, data scope line, slim
  nav with hamburger sheet on mobile.
- Board arena: blue rail, centre draft-order spine, red rail on
  desktop; stacked rails with a horizontal timeline rail on mobile.
  Current slot is violet with a lime edge. Filled pick slots are
  solid tiles; bans are struck through on a recessed wash.
- Next Action cards: large physical cards, rank numeral huge, first
  card oversized with lime Apply. Ranking points are labelled as
  points, never probability.
- Champion pool: chunky tappable tiles, min 44px targets, locked
  tiles visibly recessed with a text tag, search and role filter as
  pill keys.
- Win-rate strip: broadcast score bug, giant tabular percentage,
  blue and red bar with the lime edge on the leading side.
- Tables: court-line rows, sticky-feel header wash, horizontal
  scroll inside the wrapper on mobile, never page overflow.
- Prep sheet: one printed page, black on white, only the sheet.
- States: loading, empty, and error keep the arena language with a
  clear label and next step. Focus ring is 3px violet-deep offset
  2px on light, lime on the violet band.

## Motion

- Physical and short: 180 to 320ms, transform and opacity only,
  ease cubic-bezier(0.2, 0.9, 0.25, 1). Tiles lift 2px on hover,
  settle on lock. Section bands reveal once on scroll. The current
  slot outline breathes slowly. Everything stops under
  prefers-reduced-motion, including smooth scroll.

## Do and do not

- Do spend lime once per view on the recommended action.
- Do keep blue and red meaning side only.
- Do label every number with its unit and sample where the data
  carries one. Ranking points are not probability. Bans are not in
  the pick model. Pair history is descriptive, no points.
- Do not use brown, cream ledger paper, gold rules, glass panels,
  generic navy, stat card grids, spheres, or cubes.
- Do not add external fonts, CDNs, or dependencies.
- Do not hide meaning in color alone; every state has text.
