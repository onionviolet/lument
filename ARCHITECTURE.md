# Lumen architecture

## Implemented boundaries

- `model.ts` defines sets/cards, immutable session question snapshots, raw attempts with separate manual overrides, revision-specific card reviews, preserved source revisions, notes, course objectives and activity evidence.
- `engine.ts` owns normalization, accepted answers, question generation, matching solvability, numeric and activity grading, and transparent review scheduling. Open arguments return `null`, not an invented score.
- `db.ts` owns IndexedDB (schema v2): per-record stores, diff saves, the generation check for concurrent tabs, content-addressed media blobs and the one-time v1 migration. `media.ts` maps media fields and refs. `backup.ts` and `zip.ts` write and read `.lumen.zip` backups. `storage.ts` owns strict nested backup validation, conflict-refusing merge and set exports. `imports.ts` handles quoted CSV/TSV and pasted-list parsing.
- `ai.ts` owns capability-based provider routing, previewable context, text/structured adapter contracts and reviewed artifact acceptance. `AIWorkspace.tsx`, `AISettings.tsx` and `StructuredDraftEditor.tsx` expose inspectable context and editable durable objects. `ai-validation.ts` validates portable extensions. `primitives.ts` declares implemented course interaction contracts and refuses unknown generated objects. `scripts/ai-gateway.mjs` keeps explicitly supplied remote credentials outside browser data. None has grading or scheduling authority.
- `documents.ts` reads selected files and controls cancellation/timeouts. `document-worker.ts` extracts PDF pages with PDF.js and Word text with Mammoth in a dedicated worker. `document-contract.ts` validates portable extraction/page metadata. Extracted content renders as literal text; no converted document HTML is executed. The original bytes and extracted text remain in the existing source revisions and IndexedDB authority. Worker assets join the production offline precache.
- Page components provide dashboard, set editing, setup/studying, reading/notes, course activities, analytics and settings. `ui.tsx` provides local rich rendering and dialogs with focus containment/return. `scripts/service-worker.mjs` generates a build-hashed precache for the production bundle and local math fonts.

## Deliberate choices

The database `lumen-learning-v2` keeps one record per object (`objects`), per history entry (`history`) and per review (`reviews`), plus `meta` (generation, order lists, preferences, AI configuration) and `blobs` (images and uploaded originals keyed by SHA-256). The in-memory workspace keeps the v1 shape with `lumen-blob:<sha256>` references in media fields; a save diffs object identity against the last saved state and writes only changed records in one transaction. Media loads as object URLs only when shown. Large learner objects and images stay out of localStorage; the app does not use localStorage. The editor pages through 30 cards, set detail shows its first 100, and large flashcard sessions avoid constructing unnecessary distractors. Review lookup and reconstruction use maps/sets. This is a straightforward browser candidate, not a plugin framework or a second desktop data authority.

Sessions preserve the card text, images and revision used when they began. A card edit starts a new revision's review record without rewriting saved responses. A manual “I was correct” records an override while preserving the original submitted response and original machine mark. A correction rebuilds review state from ordered attempts. Known reports remain separate from checked results.

The review heuristic is explicit: checked correct retrieval uses 1 day, then 3 days, then doubles to a 180-day cap; a correct answer before the item is due is counted but does not grow the interval or move the due date; a miss returns after 10 minutes. A known report or learner-reviewed argument schedules a short return without proving mastery. These are practical scheduling rules, not a claim of scientific calibration.

Source originals and copied revisions remain separate from notes and derived cards. Source changes do not delete old context. Browser file copies cannot detect later filesystem changes automatically. External locations can be retained as paths/links; availability can be marked explicitly. Instructor pacing and exam emphasis are absent until evidence is supplied.

## Backup format

Version 2 is a store-only ZIP (`*.lumen.zip`, readable with any unzip tool):

- `manifest.json`: `{"format":"lumen-backup","version":2,"exported":"ISO timestamp","media":[{"hash","type","size"}],"missing":["sha256"],"workspace":{"schema":1,...}}`
- `media/<sha256>`: the exact bytes of each image or uploaded original.

The workspace contains `sets`, `folders`, `reviews`, `sessions`, `sources`, `notes`, `courses`, `evidence`, `preferences` and the optional assessment, artifact and AI arrays. Media fields hold `lumen-blob:<sha256>` refs; pasted sources retain their exact original string. Source revisions retain file name, timestamps, text and original. Sessions include question snapshots, response fields, raw attempts, completion state, timing and match state. `missing` lists media that was already absent on the exporting device; those refs restore without a file.

Restore checks the manifest's CRC, validates nested shapes and that every ref is listed, then checks each media file's size and SHA-256 before anything is written. Media is stored first (content-addressed, so an interrupted restore leaves only unused files), then objects merge in one transaction. Overlapping IDs are refused. Restoring keeps current preferences and AI configuration unless the learner checks the option to take them from their own backup.

Version 1 JSON backups (`format: "lumen-backup", version: 1`, media as data URLs) still restore up to 400 MB; their media moves to blobs on import. Single-set export stays a small v1 JSON file with inline media.

## Recovery and updates

Writes are serialized. A failed quota/write operation aborts its transaction and reports the failure. The current in-memory draft remains exportable. Other tabs cannot silently overwrite a newer generation. Opening a tab does not write unchanged state. Saving errors must be resolved or the draft exported before reloading.

The service worker caches only same-origin bundled resources. Its cache lookup ignores the local server's `Vary: Origin` for these immutable assets, allowing module and font requests to match precached copies offline. Build updates replace shell caches while leaving IndexedDB untouched. On first load, a build with schema v2 copies the v1 workspace into `lumen-learning-v2`, verifies the copy and every media hash, and then marks the v1 database so an old-build tab's next save aborts instead of diverging. The v1 data itself is never rewritten. If the upgrade cannot be verified, the v2 copy is deleted and the app keeps using v1 storage with a notice. All runtime source/model sends require a learner action; remote Markdown images are omitted and external links open only on interaction.

## Product state

Source implemented, production bundled, and the specific browser workflows in `outputs/VERIFICATION.md` tested. No commit, publication, installation, old-project reuse, real learner-file intake or human acceptance is implied.

## AI-native extension

See `docs/AI-NATIVE.md` for the requirement map, exact privacy/routing contracts, provider setup, additive v1 data format and rollback bounds. Artifact acceptance creates ordinary learner-owned content, never attempts, grades, review schedules or mastery. Generated course activities retain the source revision used, even after a later source edit.

## Document intake extension

See `docs/DOCUMENT-INTAKE.md` for the additive v1 fields, exact-source return, verification and extraction limits. No database-store migration or learner-data rewrite is required.

## Bounded assessment extension

`assessment.ts` owns authored choice validation, exact-set grading, frozen run/item/source snapshots, raw retries, disclosure and recent-exposure evidence, demand-compatible use of the existing scheduler, and nested portable-record validation. `Assessments.tsx` exposes standalone authoring, practice/test/resume, history and due return; `QuestionFields.tsx` is shared with the structured AI draft editor. `storage.ts` validates and merges all five optional assessment arrays within v1. App assessment writes clear generic Undo rather than rolling back raw history. Existing card/session and course activity authorities remain in place. See [the current assessment owner](docs/ASSESSMENT.md) for policies, recovery bounds and evidence, including the older-reader compatibility limit.
