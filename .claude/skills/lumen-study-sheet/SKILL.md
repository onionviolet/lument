---
name: lumen-study-sheet
description: Draft, check and render an illustrated Lumen study sheet (worked questions grouped by style, each with a lesson) from the user's own notes or sources. Use when someone wants a printable worked review sheet.
---

# Make a Lumen study sheet

1. Read `docs/TEACHING-GUIDANCE.md` (or call the studio's `teaching_guidance` tool). Question first, every step explained, a Teach line per question.
2. Draft a `lumen-study-sheet-1` JSON file. The schema is in `studio/core/study-sheet.ts` (or the `study_sheet_schema` tool), and `studio/examples/counting-demo.sheet.json` is a complete example. Group questions into styles, give each style a lesson (idea, spot, move, why, trap), and add `readings` when a question can fairly be read two ways.
3. Check every answer by working it yourself. Do not copy an exact assigned homework or exam problem from an open course; use a different example that drills the same method.
4. Validate with the `validate_study_sheet` tool, or run the CLI, which fails on schema errors: `node studio/cli.mjs path/to/sheet.json out-dir`. It writes HTML, plus a PDF when Chrome is installed.
5. Hand back the file paths and any lint warnings you left in place.
