# Lumen architecture

## Implemented boundaries

- `model.ts` defines sets/cards, immutable session question snapshots, raw attempts with separate manual overrides, revision-specific card reviews, preserved source revisions, notes, course objectives and activity evidence.
- `engine.ts` owns normalization, accepted answers, question generation, matching solvability, numeric and activity grading, and transparent review scheduling. Open arguments return `null`, not an invented score.
- `db.ts` owns IndexedDB (schema v2): per-record stores, diff saves, the generation check for concurrent tabs, content-addressed media blobs and the one-time v1 migration. `media.ts` maps media fields and refs. `backup.ts` and `zip.ts` write and read `.lumen.zip` backups. `storage.ts` owns strict nested backup validation, conflict-refusing merge and set exports. `imports.ts` handles quoted CSV/TSV and pasted-list parsing.
- `ai.ts` owns capability-based provider routing, previewable context, text/structured adapter contracts and reviewed artifact acceptance. `AIWorkspace.tsx`, `AISettings.tsx` and `StructuredDraftEditor.tsx` expose inspectable context and editable durable objects. `ai-validation.ts` validates portable extensions. `primitives.ts` declares implemented course interaction contracts and refuses unknown generated objects. `scripts/ai-gateway.mjs` keeps explicitly supplied remote credentials outside browser data. None has grading or scheduling authority.
- `documents.ts` reads selected files and controls cancellation/timeouts. `document-worker.ts` extracts PDF pages with PDF.js and Word text with Mammoth in a dedicated worker. `document-contract.ts` validates portable extraction/page metadata. Extracted content renders as literal text; no converted document HTML is executed. The original bytes and extracted text remain in the existing source revisions and IndexedDB authority. Worker assets join the production offline precache.
- Page components provide dashboard, set editing, setup/studying, reading/notes, course activities, analytics and settings. `ui.tsx` provides local rich rendering and dialogs with focus containment/return. `scripts/service-worker.mjs` generates a build-hashed precache for the production bundle and local math fonts.

## Deliberate choices

The database `lumen-learning-v2` keeps one record per object (`objects`), per history entry (`history`) and per review (`reviews`), plus `meta` (generation, order lists, preferences, AI configuration) and `blobs` (images and uploaded originals keyed by SHA-256). The in-memory workspace keeps the v1 shape with `lumen-blob:<sha256>` references in media fields; a save diffs object identity against the last saved state and writes only changed records in one transaction. Media loads as object URLs only when shown. Large learner objects and images stay out of localStorage; localStorage holds only small navigation preferences (pins, recents, sections and record IDs), never learner content or evidence. The editor pages through 30 cards, set detail shows its first 100, and large flashcard sessions avoid constructing unnecessary distractors. Review lookup and reconstruction use maps/sets. The optional desktop shell uses the same IndexedDB authority in a separate profile. Transfer between profiles is an explicit validated backup/restore operation; there is no live shared-store or synchronization claim.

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


## EMT quiz extension, October 22

Additive content model 2 inside `schema: 1`: optional item `meta` (status, key origin, jurisdiction, target, blueprint tags, authority records, audit), optional table `rows`, formats `options-table`, `build-list` and `ordering` with rules `exact-table-v1` and `exact-sequence-v1`, optional run fields (`flags`, `position`, `nav`, `origins`, `profile`, `notes`, `highlights`), and later optional item fields `meta.starred`, `case` (shared stem), `image` (a media blob ref plus required alt text) and the `numeric` format (rule `numeric-tolerance-v1`, key = value and tolerance, one unit option). `mapMedia` walks question images so backups and media cleanup see them. `src/db.ts` is unchanged. `demand()` ignores `meta`, so promotion never resets evidence. Draft, disputed and retired items cannot start a run. Backups using any new field are envelope version 3 (v1, v2 and v3 are all read). `src/emt.ts` holds the pure builders, coverage, lint, adaptivity and draft import; `QuizRunner.tsx` and `QuizHub.tsx` are the UI over the existing grading, frozen-run and scheduling code. Cross-collection runs use a virtual run `collectionId` and an item-to-origin map. Details and limits: [EMT quiz implementation](docs/EMT-QUIZ-IMPLEMENTATION-2026-10-22.md).

## Recognition drill, December 6

`recognition-drill.ts` owns the deck format (`lumen-recognition-drill-1`: units, question types with cues, method, steps, examples and an optional named generator), seeded generators, raw answer records and the derived per-type standing and next pick. A deck is a third study-file kind (`drill`) beside sheets and lessons, so file import, revisions, course filing and the `queue_study_file` MCP route are shared. Answers are the optional `drillAttempts` history field; nothing else is written. Workspaces with either use backup envelope 12. `RecognitionDrill.tsx` renders the drill inside a saved study file. [Format and rules](docs/RECOGNITION-DRILL.md).

## Tauri desktop, November 6

`src-tauri/` owns the Tauri 2 shell; `src/tauri-desktop.ts` preserves the existing bounded desktop bridge contract. React, IndexedDB, backup envelopes and question/answer IDs retain their existing owners. Native privileges are limited to the local main window and bounded commands. Backup IPC uses binary bodies; staged transfer validates and rereads the workspace and hashes blobs before acknowledging completion. Navigation is transferred under the existing navigation key. Different existing target data is never overwritten. Normal close/quit checks the pending-save guard. The browser retains its stable origin; macOS Tauri uses `tauri://localhost` and a distinct WebKit profile. [Delivery and recovery](docs/SORTING-TAURI-2026-11-06.md) owns verification and remaining acceptance. The Electron description below is historical and describes the retained recovery shell.

## Course workspace and Electron recovery shell, October 21

**Current desktop runtime is Tauri 2** (section above). The `desktop/` Electron shell described in the last two paragraphs is the retained recovery route (`desktop:electron` scripts), not the daily app. The course-workspace paragraph is current; the Electron paragraphs are historical and their profile is separate from the Tauri one.

`course-workspace.ts` derives course resources from existing objectives, source links and readable Markdown course links in captured notes. `CourseHome.tsx` groups those objects without copying them. `Capture.tsx` preserves notes and originals through the existing state/blob path; source revisions and PDF pages follow the current reader context. `CommandPalette.tsx` opens saved objects through the same assessment-aware navigation gates. `InteractiveExample.tsx` interprets only a validated `secant-v1` specification in an ordinary Markdown note, with deterministic graph/table values and portable control state. It never records attempts or changes review schedules. Older readers preserve the spec as Markdown text.

`desktop/main.cjs` serves packaged assets through the privileged local `lumen://app/` protocol. The renderer remains sandboxed and context-isolated with Node integration disabled. The preload exposes only readiness, capture/file events, shortcut settings and revealing the machine-local profile folder. Native actions verify the main-frame sender; external course links open as http/https links in the browser, without privileged embedded web content. Files are read only after a native selection/open action and handed to the same reviewable capture. There is no source write-back API.

Desktop machine preferences live in the profile's `desktop-preferences.json`, separate from portable learning data. Global capture is off initially; normal close quits. A readiness handshake defers launch-time file events until the loaded UI can receive them. A desktop profile is independent of Chrome and the existing browser origin. The local `.app` is a development trial with manual updates and backup transfer, not an installed, signed, auto-updating or synchronized release. See [verification](docs/COURSE-WORKSPACE-IMPLEMENTATION-2026-10-21.md).
