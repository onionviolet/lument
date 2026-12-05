---
name: Lumen
description: A local-first study app with a calm paper palette, one-question-at-a-time practice and a quiet reading column.
colors:
  bg: "#f5ecdc"
  surface: "#fff9ef"
  text: "#382c22"
  muted: "#6d5643"
  line: "#ded0bb"
  accent: "#814729"
  accent-hover: "#693921"
  soft: "#f0e0cb"
  bg-dark: "#221b17"
  surface-dark: "#30251e"
  text-dark: "#f7eade"
  muted-dark: "#d4bda9"
  line-dark: "#604c3e"
  accent-dark: "#efba90"
  accent-button-dark: "#88502e"
  soft-dark: "#483328"
  ok: "#1f7a4d"
  ok-bg: "#e8f5ee"
  bad: "#a8402f"
  bad-bg: "#fcece8"
  flag: "#b86e00"
  mark-bg: "#fff0a8"
  mark-fg: "#3a2f00"
  reader-paper: "#fffdf6"
  reader-ink: "#252e29"
  reader-rule: "#dce4d9"
  reader-accent: "#366b55"
  reader-muted: "#53665b"
typography:
  ui-body:
    fontFamily: "Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif"
    fontSize: "14px"
    fontWeight: 400
    lineHeight: 1.65
  ui-label:
    fontFamily: "Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif"
    fontSize: "13px"
    fontWeight: 600
    letterSpacing: "0.01em"
  button:
    fontFamily: "Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif"
    fontSize: "14px"
    fontWeight: 550
    lineHeight: 1.35
  display-h1:
    fontFamily: "ui-serif, 'New York', 'Iowan Old Style', 'Palatino Linotype', Palatino, Georgia, serif"
    fontSize: "34px"
    fontWeight: 600
    lineHeight: 1.25
    letterSpacing: "-0.6px"
  display-h2:
    fontFamily: "ui-serif, 'New York', 'Iowan Old Style', 'Palatino Linotype', Palatino, Georgia, serif"
    fontSize: "21px"
    fontWeight: 600
    letterSpacing: "-0.3px"
  title-h3:
    fontFamily: "Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif"
    fontSize: "17px"
    fontWeight: 630
    lineHeight: 1.45
  reader-latin:
    fontFamily: "Georgia, 'Times New Roman', serif"
    fontSize: "18px"
    lineHeight: 1.85
  reader-han:
    fontFamily: "'Songti SC', 'Noto Serif CJK SC', Georgia, serif"
    lineHeight: 1.9
rounded:
  s: "6px"
  m: "10px"
  l: "14px"
spacing:
  gap-tight: "8px"
  gap: "12px"
  gap-loose: "18px"
  panel-padding: "24px"
  page-gutter: "44px"
components:
  button:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.text}"
    typography: "{typography.button}"
    rounded: "{rounded.m}"
    padding: "10px 16px"
  button-primary:
    backgroundColor: "{colors.accent}"
    textColor: "{colors.surface}"
    rounded: "{rounded.m}"
    padding: "10px 16px"
  button-primary-hover:
    backgroundColor: "{colors.accent-hover}"
  badge:
    backgroundColor: "{colors.soft}"
    textColor: "{colors.accent}"
    rounded: "{rounded.s}"
    padding: "5px 9px"
  panel:
    backgroundColor: "{colors.surface}"
    rounded: "{rounded.l}"
    padding: "24px"
  notice:
    backgroundColor: "{colors.soft}"
    rounded: "{rounded.m}"
    padding: "10px 16px"
  input:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.text}"
    rounded: "{rounded.m}"
    padding: "11px 12px"
  tooltip:
    backgroundColor: "{colors.text}"
    textColor: "{colors.bg}"
    rounded: "{rounded.s}"
    padding: "6px 10px"
---

# Design System: Lumen

Source of truth: `src/style.css` (plus four small component sheets: `ActivityPage.css`, `QuizCalculator.css`, `QuizGraph.css`, `StructuredFeedback.css`; `ReviewedTopics.css` has no rules to record). Behavior rules for corners, motion, hover, tooltips and copy live in [docs/UI-FEEL-RULES.md](docs/UI-FEEL-RULES.md) (R1 to R4, partly enforced by `src/ui-feel.test.ts`); this file cites them and does not repeat them. The accepted structure decisions are in [docs/REIMAGINE-2026-12-04.md](docs/REIMAGINE-2026-12-04.md). No PRODUCT.md exists, so this file records visuals only. Frontmatter holds the default palette (parchment) in light and dark; dark values carry a `-dark` suffix.

## Overview

**Creative North Star: "The Study Desk"**

Lumen reads like paper on a desk: warm parchment ground, a lighter sheet for each panel, one brown-copper accent, one hairline for every edge. It is a place for repeated, focused work, so chrome stays quiet and the answer, the question or the passage is the loudest thing on screen. This name is a descriptive label for the built system, not a brand claim.

Two surface modes share one token set:

- **Operate**: study, practice, quiz runner, set and course management. Interface sans, tight 13 to 14px controls, panels and tiles, one primary action per view.
- **Read**: lesson, source and note reading. A self-contained "sheet" with its own ink, paper and rule variables, a serif reading face, generous leading and a narrow measure.

**Key Characteristics:**
- Flat by default: one faint panel shadow, a second lift shadow only on hover.
- Tints come from `color-mix` on `--accent`, `--surface`, `--text`, so every palette and dark theme follows.
- Three palettes (`indigo`, `forest`, `parchment`) and light/dark, switched by `data-palette` and `data-theme` on `<html>`. Parchment is the default (`defaultPalette`, `src/model.ts:224`).
- Headings use a system serif display face; everything else uses the interface sans.

## Colors

A warm neutral ground with one saturated accent per palette. Names below are for the default parchment palette; the other palettes swap the same eight variables.

### Primary
- **Copper Ink** (`accent` #814729; dark `accent-dark` #efba90): links, active tab underline, selected states, focus tint, primary button fill. Primary button fill is `--palette-button` (#814729 light, #88502e dark, hover #693921 / #734226), separate from the text accent so white label contrast holds in dark mode.

### Neutral
- **Parchment** (`bg` #f5ecdc; dark #221b17): page ground.
- **Sheet** (`surface` #fff9ef; dark #30251e): panels, inputs, sidebar, header.
- **Brown Ink** (`text` #382c22; dark #f7eade): body text. Tooltips invert it (text as ground, bg as ink).
- **Dust** (`muted` #6d5643; dark #d4bda9): secondary text, captions, borders on dark.
- **Hairline** (`line` #ded0bb; dark #604c3e): every border and divider.
- **Wash** (`soft` #f0e0cb; dark #483328): badges, notices, hover and selected backgrounds.

### Semantic
- **Correct** `ok` #1f7a4d on `ok-bg` #e8f5ee; **Missed** `bad` #a8402f on `bad-bg` #fcece8; **Flagged** `flag` #b86e00 (dark: #6fd3a0, #ff9c8a, #ffc266, with dark washes #1e3a2d and #432723). Declared at `style.css:2513-2525` for the quiz runner.
- **Highlight** `mark-bg` #fff0a8 with `mark-fg` #3a2f00 for reading marks (dark #5a4a10 / #fff3c2).

### Other palettes
- **Indigo**: bg #f7f6f2, surface #fffefa, accent #4b51bd (dark accent #b2b6ff, bg #141820). Defined in the second `:root` at `style.css:2009`.
- **Forest**: bg #edf4ef, accent #235f4a (dark #9be0bd), at `style.css:3434`.
- **Per-course tone**: `.course-home[data-tone="1|2|3"]` overrides only `--accent` and `--soft` (teal, sienna, plum; `style.css:2469-2491`).

### Reader sheet variables
`--lesson-ink`, `--lesson-paper`, `--lesson-rule`, `--lesson-accent`, `--lesson-muted`, set on `.lesson-reader` and `.source-reader` (`style.css:3499-3536`). Light is a cream sheet with green accent (#fffdf6 / #252e29 / #366b55); sepia is #f4ead5 / #433628 / #7b5527; dark is #262523 / #e4dccb / #d2b37e. The reader theme is a per-reader control, separate from the app theme, though the app's dark theme also darkens the reader.

### Named Rules
**The Variable-Only Rule.** Component colors come from the variables above. A new surface that needs a tint uses `color-mix` on them. Hard-coded hex breaks dark mode and the two other palettes (see Known drift).

**The One Accent Rule.** One accent hue per palette. Status colors are used only for answer state, never decoration.

## Typography

**UI face:** Inter, falling back to the system sans (`-apple-system`, `Segoe UI`). Inter is named but not bundled; in practice the platform face renders.
**Display face:** `--display`, a system serif stack (`ui-serif`, New York, Iowan Old Style, Palatino, Georgia). Applied to `h1`, `h2`, `.brand`, `.today-count`, `.quiz-start h3`, `.quiz-graph h3` and group headings.
**Reading faces:** Georgia for Latin; Songti SC / Noto Serif CJK SC (then Georgia) for Han.
**Mono:** `ui-monospace` for code and tokens only (`style.css:782`, `954`).

**Character:** a quiet serif voice on titles over a neutral sans working surface, then a book-like serif inside the reader.

### Hierarchy (as used)
- **Display / h1** (600, 34px, lh 1.25, ls -0.6px): page titles. Course hero uses `clamp(30px, 4vw, 49px)` in Georgia at lh 1.13, max 22ch.
- **Headline / h2** (600, 21px, ls -0.3px): section titles.
- **Title / h3** (630, 17px, lh 1.45): panel and item titles.
- **Body** (400, 14px, lh 1.65 on `p`): interface copy. Rich text runs 1.7 to 1.8.
- **Label** (600, 13px, ls 0.01em): form labels. Buttons are 14px at weight 550.
- **Small / caption** (12px; save bar and chips 10 to 11px): meta lines.
- **Eyebrow** (12px, 600, ls 0.02em, no uppercase): a small true label above a title. The raw `.eyebrow` rule at `style.css:159` is uppercase 10px, but a later override at `style.css:4782` turns it into sentence case; the override is the shipped look.
- **Reader Latin** (Georgia 18px, lh 1.85 to 1.9): `.source-reader .rich` and Latin lesson pages (`.lesson-reader:not([data-han]) .lesson-page-text`, `style.css:3548-3562`). Reader paragraphs inherit the reader's leading instead of the global `p` 1.65, and use `text-wrap: pretty`. Size is a user setting; non-Han text is scaled to 0.76 of the Han size (`FolderReader.tsx:855`).
- **Reader Han** (Songti, lh 1.9, 2em first-line indent after the first `h2`): `.lesson-reader[data-han]`. Reader `h1` is `clamp(1.85rem, 1.25rem + 2vw, 3rem)` at lh 1.28, balanced.

### Named Rules
**The Display-Is-For-Titles Rule.** `--display` is for headings and big counts only. Body, labels and buttons stay in the interface face (UI-FEEL-RULES, Look).

**The Han Measure Rule.** Han text measures about 34 characters per line (`max-inline-size: 34em`, `style.css:3566` and `4137`), centered. Latin reading holds about 70 characters per line: lessons at `33em` of Georgia, sources at `calc(33 * var(--reading-size))` so the measure follows the reader's size setting (`style.css:4110-4115`; `Library.tsx` sets `--reading-size`). Use em or the size variable, not `ch`, which is the width of "0" and lets Georgia run near 85 characters. Other Latin prose caps near 65 to 76ch (`style.css:2176`, `2300`, `3137`).

## Layout

- **Shell:** fixed 238px left sidebar (brand, search and capture, four verbs, expandable course rail, backup state at foot), `main-shell` offset by the sidebar, 85px header, then a centered `main` (max 1380px, padding 25px 44px 70px). Below 800px the sidebar becomes a drawer; breakpoints at 1500, 1150, 900, 800, 760, 600, 480 and 1050px.
- **Rhythm:** there are no spacing variables. Observed steps are 8, 12, 14, 18, 24 and 44px (gaps, panel margin, panel padding, page gutter). Use these and keep gaps on the 4px grid.
- **Operate pages:** card and tile grids use `repeat(auto-fit, minmax(200px, 1fr))`; settings and setup pages cap near 850px; the guide page caps at 860px (`.study-guides`).
- **Read pages:** the reader is one centered sheet, padding `clamp(1.25rem, 4vw, 3.25rem)`, with an optional section list on the side (`.folder-reader-layout:has(.lesson-sectioned)`, max 72rem). Han text is a 34em column and Latin text a 33em one, both centered; paragraph focus dims other blocks to opacity .32.
- **Touch:** quiz controls and reader toolbar use 44px (2.5rem to 2.75rem) minimum height.
- **Navigation:** a location bar (course, section, item) with the course's other sections; course tabs scroll horizontally.

## Elevation & Depth

Tonal layering first, shadow second. Panels sit on the ground by contrast and a one-pixel hairline; the default `--shadow` is almost invisible (`0 5px 22px #262c5506`) and is `none` in dark.

### Shadow Vocabulary
- **Panel** (`--shadow`): panels, tiles at rest.
- **Lift** (`--lift`: `0 1px 2px` and `0 6px 18px`, both `color-mix` of `--text`): primary button hover, tile hover, tooltip.
- **Reader sheet** (`0 .5rem 1.875rem` with a tinted hex): the reading sheet only.
- **Focus** (`0 0 0 3px color-mix(accent 22%)`): text inputs on `:focus-visible`.
- **Overlay** (`0 8px 24px #0002`/`#0004`): popovers and menus.

**The Flat-At-Rest Rule.** Rows and tables never carry a shadow. Hover on rows and table cells is a background shift to `--hover` (`color-mix(accent 9%, surface)`).

## Shapes

Three corners only: `--r-s` 6px (badges, chips, tooltips, small controls), `--r-m` 10px (inputs, buttons, rows, notices), `--r-l` 14px (panels, cards, tiles). A nested corner is never rounder than its parent (UI-FEEL-RULES R1). Exempt: pills at 20px and up (date pill), 50% dots and avatars, and hairline marks at 4px and under. Empty states use a dashed hairline at `--r-l`. Borders are 1px `--line`; selection uses a 2px accent underline, or a 3px accent left border on the "next" card.

## Components

### Buttons
- **Base:** every `button` and `a.button` is a 10px by 16px, 14px/550, `--r-m` bordered chip on `--surface`; hover turns the ground to `--soft` and the border toward the accent (40% mix).
- **Primary (`.primary`):** accent fill (palette button color), white label, darker hover, plus `--lift` under `(hover: hover)`. One per view.
- **Quiet (`.quiet`):** transparent border and ground. **Icon (`.icon`):** 7px padding. **Danger (`.danger`):** red text on the base button.
- **Press:** every enabled button scales to 0.97 on `:active` (0.99 for tiles and options). Disabled is 48% opacity.
- **Focus:** buttons and links get a 3px outline offset 3px; inputs get a border-to-accent plus the 3px focus tint.

### Chips and badges
- `.badge`: `--soft` ground, accent text, 11px, `--r-s`. `.guide-chip`: 11px, 14% accent mix, `--text` color. Date pill: 11px, hairline, 20px radius.

### Panels and tiles
- `.panel`: `--surface`, 1px `--line`, `--r-l`, 24px padding, 18px bottom margin, `--shadow`. `.set-tile`: `--r-l`, 21px padding, min height 188px, hover border toward accent plus lift.
- Guide item (`.guide-item`): `--r-l`, 14px by 16px padding; lesson box on `--soft` at `--r-m`; collapsed section is a single `--soft` line.

### Inputs
- 11px by 12px, `--surface`, 1px #d7d9e5, `--r-m`; label above at 13px/600, 8px gap. Hover shifts the border toward accent (45%). Checkbox and radio are 17px with `accent-color`.

### Notices and save bar
- `.notice`: `--soft`, `--r-m`, 10px by 16px, 13px, margin 8px 44px, rises in over 200ms (the one arrival animation, with quiz results). Carries Undo where a change can be undone (UI-FEEL-RULES).
- `.save-bar`: 10px muted line under the header, always visible ("Saved on this device" and backup age). `.save-bar.failed` turns the bar red-tinted with a dark override.

### Tabs and navigation
- `.tabs`: 17px by 12px buttons on a hairline rule, active text and 2px underline in accent. `.course-tabs`: 13px, active is a `--soft` fill with an inset 2px accent underline, scrolls sideways. `.sidebar-nav`: 9px by 12px rows at `--r-m`, 14px, hover on `--soft`.

### Tables
- `.quiz-table`, `table.data`, `.forecast-table`: full width, collapsed borders, 1px `--line` bottom rule, 6 to 8px cell padding, 14px, tabular numerals for counts. Row hover is `--hover`. Wide tables scroll in `.quiz-table-wrap`.

### Quiz runner (signature)
- One question per screen; options are bordered `--r-m` rows that pick with `--hover` and an accent border; a sticky Check bar; results rise in over 200ms; correct and missed use `ok` and `bad` pairs; graph and calculator pieces share the same tokens.

### Tooltip
- One app tooltip (`.tip`, `src/Tooltip.tsx`): `--text` ground, `--bg` ink, 12.5px, `--r-s`, `--lift`, 125ms in. Icon-only buttons get it from `aria-label`; `data-tip`, `data-keys` and a line break for a "peek" (UI-FEEL-RULES R3).

## Motion

Tokens: `--ease: cubic-bezier(0.23, 1, 0.32, 1)`, `--fast` 120ms, `--base` 200ms. Transition only color, border, shadow, `scale` and `opacity` (R2); no `transition: all`. Do not animate frequent actions (next question, sidebar, typing). Under `prefers-reduced-motion: reduce` all animation and transition is disabled globally. Hover styles sit inside `@media (hover: hover)`.

## Do's and Don'ts

### Do:
- **Do** use `--r-s`, `--r-m`, `--r-l` and nothing else for corners on new controls.
- **Do** build tints with `color-mix` on `--accent`, `--surface` and `--text`.
- **Do** add a hover rule in the same change as any new clickable row or card, inside `(hover: hover)`.
- **Do** put reading content inside the reader sheet variables and keep Han at a 34em measure and Latin at 33em (never `ch`).
- **Do** name buttons by action and object, and write empty states as what is missing plus the next step (UI-FEEL-RULES, Words).

### Don't:
- **Don't** hard-code hex colors, fonts or radii in a component sheet; they miss dark mode and the other palettes.
- **Don't** use `title=`, all-caps labels or taglines above titles (R3, R4).
- **Don't** animate width, height or `all`, or any motion longer than 300ms.
- **Don't** use `--display` for body text, buttons or labels.

## Known drift

Recorded, not repaired. All in `src/style.css` unless noted. These are not part of the system above.

1. **Duplicated root tokens (repaired December 5).** The first `:root` and first dark block now hold only the font stack, `--shadow` and the root colour and background, which read `var(--text)` and `var(--bg)`; the palette colours live once, in the course workspace `:root` (2009) and its dark block (2026). Some first-pass values (`.set-tile` hover `#d6d3f1`, line 535; `.badge` ground `#f1f1f9`, line 540) still belong to the old indigo.
2. **Hard-coded lavender outside tokens.** `.brand-mark` shadow (242, #5353c922, hidden by `.brand-art`, which ships), the dark `.stat-icon` and `.set-tile .badge` grounds. The avatar and empty-state icon moved to `--soft`, `--line` and `--accent`, and the unused `.dashboard-hero`, `.hero-art` and `.art-card` rules (indigo gradient, no component renders them) were removed, on December 5.
3. **Fonts outside `--display` and the reader stack.** Georgia is repeated at 1275, 1344, 2136, 2164, 2227, 3553 and 4125 (3553 and 4125 are the reader stack itself, set per rule rather than through a variable); the Songti stack is repeated at 3545, 3601 and 4136. `Inter` is named at line 3 with no bundled font file.
4. **Focus outlines (repaired December 5).** The lilac rings now use `var(--accent)` in every palette; measured ring contrast is 6.0 to 11.0 against the ground in all six palette and theme pairs.
5. **Radii (repaired December 5) and literal shadows.** Every radius between 5px and 19px, in px, rem or em and per corner, now uses `--r-s`, `--r-m` or `--r-l`; `ui-feel.test.ts` R1 checks all units. Shadows with literal hex remain at 242, 478, 536, 718, 3510, 3537 and 3775; several carry palette-specific tints on purpose.
6. **Undefined token (repaired December 5).** `.medical-terms` used an undefined `var(--border)`; it now uses `var(--line)` and `var(--r-s)` (`style.css:3142`).
7. **Uppercase labels (repaired December 5).** No rule sets `text-transform: uppercase` now; the four former caps labels keep their size at sentence case with 0.01em tracking. `ui-feel.test.ts` R4 checks it, and a new check fails on any `var(--x)` that is neither defined in CSS nor set inline by a component.
8. **Reader and guide one-offs.** Star mark `#d08a1c` (`.chinese-word[data-unsure]`), `.guide-visual` background `#fff` (5454) and `.save-bar.failed` #fff1ed (387) are literal; roughly 233 lines of `style.css` contain a hex color.
