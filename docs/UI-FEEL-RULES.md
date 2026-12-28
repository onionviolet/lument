# UI feel rules

How Lumen's interface should respond and read. These rules came out of the [feel review of November 13, 2026](FEEL-REVIEW-2026-11-13.md). `src/ui-feel.test.ts` checks the ones marked "checked"; the rest need a person's eye.

## Response

- **R1 Corners (checked).** Use `var(--r-s)` for small controls, `var(--r-m)` for inputs, buttons and rows, `var(--r-l)` for panels and cards. A nested corner is never rounder than its parent. Pills (20px and up) and hairline marks (4px and under) are exempt.
- **R2 Motion (checked).** Durations come from `--fast` (120 ms) and `--base` (200 ms) with `--ease`. Nothing runs longer than 300 ms. Animate `scale`, `translate`, `opacity` and colours; never `transition: all`, never width or height. Every control answers a press through the base `:active` rule. All motion stops under `prefers-reduced-motion`.
- **Hover.** Anything clickable changes on hover: at least a background or border shift. Put hover styles inside `@media (hover: hover)` so touch screens do not get stuck states. A new clickable row or card needs its hover rule in the same change.
- **Frequency.** Do not animate what a learner does hundreds of times: next question, the command palette, tabs, the side panel, typing. Motion is for things that arrive rarely, such as a checked answer or a notice.
- **R3 Tooltips (checked).** No `title=` on page elements. Icon-only buttons get a tooltip from their `aria-label` automatically. Use `data-tip` for anything else, `data-keys` for a shortcut, and a line break in `data-tip` for a peek (title, then facts). A tooltip never holds something the learner needs to finish a task.
- **Undo over confirm.** Where a change can be undone, do it at once and offer Undo in the notice. Keep a confirm dialog only for changes that cannot be undone or that remove a lot.

## Words

- **R4 No slogans (checked).** No all-caps lines, no taglines above a page title. A small label above a title must say something true about this page now: a date, a count, the course, the mode.
- **Subtitles say what you can do here**, in one sentence, or are left out.
- **Buttons name the action and its object**: "Save reviewed collection", not "Continue".
- **Empty states say what is missing and the next step.** No encouragement copy.

## Look

- **R5 Colors come from the tokens (checked).** No color is written into a page, the frame or a board. Use `color-mix` with `--accent`, `--surface` and `--text` for tints, so both looks and every palette follow. The test also measures text contrast in the dark and the light look.
- Yellow (`--hl`) marks what is open or picked and nothing else. The filled button marks the one next step.
- Controls and headings use the interface face, 11 px at the smallest. Readings use `--reading` at their own size.
- Lumen starts dark. [DESIGN.md](../DESIGN.md) says what earns a tab, a panel or nothing at all.
