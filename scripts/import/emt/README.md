# EMT import tooling

Idempotent batch importers that read EMT study material read-only and write import-ready
JSON drafts into the gitignored folder `work/emt-import/`. Nothing here touches the Lumen
database, a browser profile, Anki, or the source folders.

## Usage

```
node scripts/import/emt/emt-batches.mjs \
  --vault <vault plans dir> --itembank <itembank checkout> \
  [--itembank-courses <dir>] --out work/emt-import [--dry-run] [--only <slug>[,<slug>]]
```

Defaults point at the local vault, `~/code/itembank` and `~/Documents/itembank-courses`.
`--only` matches a slug or slug prefix (`exam1`, `quiz-c1b`, `e2-scenarios`, `ch1-7-practice`,
`unit1-authority`, `stems`, `anki-future-itembank`). `--out` must resolve inside `<repo>/work/`
and not into a browser profile or database path; anything else is refused.

## Output

- `<batchId>.draft.json`: an authoring draft body `{id, title, items, updated}` of `ChoiceItem`s.
- `<batchId>.seeds.json`: prompt seeds (constructed-response prompts and suspended Anki question
  notes). These are not choice drafts.
- `manifest.json` and `REPORT.md`: counts, skipped items with reasons, missing sources. No question text.

`batchId = emt-<slug>-<first 8 hex of sha256 of the source file bytes>`; item id is
`<batchId>:<n>`. Re-running with unchanged sources rewrites byte-identical files. A changed source
gets a new batchId and a new file; old files are left in place. The retrieval date is reused from an
existing file for the same batch, so reruns on a later day do not change bytes.

## Draft-only rule

Every item is `status: "draft"` with `keyOrigin: "agent"`. Agent-written keys are not keys: the
learner confirms them in the app. No `meta.authority` is written. The source is left unbound
(empty `id`, `revision`, `excerpt`) and the learner binds it to a passage in the app. Virginia
items get `jurisdiction: "virginia"` and an audit note. Multiple-response items that are not
2 of 5 or 3 of 6, and single-choice items without 4 options, get `trainingVariant: true`.
Agent model answers in seeds are not evidence of what the learner knew.

Build-list items whose source uses every step become `ordering`. Option order is the source's
order, which for ordering items is the correct order, so the app must shuffle on display.

## Tests

`npx vitest run scripts/import/emt`. Fixtures in `fixtures/` are synthetic and contain no real
content. One test group validates real output in `work/emt-import/` when it exists locally.
