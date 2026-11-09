# Lumen

A private React + TypeScript learning workspace. No account, telemetry, paid service, or network provider is required for studying.

## Run the application

From this project folder:

```sh
npm ci --cache ./work/npm-cache
npm run build
npm run preview
```

Open **http://127.0.0.1:5173/**. The preview command refuses to silently select another port. Always use this exact origin; `localhost`, another port, or another browser profile has a different IndexedDB store.

For source development, stop preview first, then run `npm run dev`. Both commands use the same origin. Development has no new offline precache; use the production build to test offline behavior. Do not keep an old production service worker active when intentionally testing development assets: use a separate temporary browser profile for development, or unregister the worker without clearing IndexedDB.

After the first production load and successful service-worker installation, the application shell, math fonts and studying work offline. The local server remains the entry point while online. Browser storage can still be cleared, so keep complete downloadable backups.

## Course workspace and desktop app

Open a course from **Your courses** in the sidebar. Its home brings together sources/notes, lessons/artifacts, linked sets/questions and website links. Pin a course, return to its recent context, or use **Quick capture** to keep a note, quotation, link, document or photo. **⌘/Ctrl K** opens the command palette; **⌘/Ctrl Shift C** opens capture. Files/photos are reviewed before preserving their originals; photos are not automatically transcribed.

Under **Lessons & artifacts**, **Add secant example** creates an original interactive mathematics note. Its graph, table and control position save together and travel in complete backups. It is exploration, not a graded attempt. Direct set studying still works without a course.

The optional desktop trial uses the same production UI with a private profile:

```sh
npm run desktop
# Or build an unsigned app for this machine:
npm run desktop:package
```

The desktop commands use Tauri 2 with the platform WebView. Rust and platform build tools are required. `desktop` uses the existing strict development origin; `desktop:package` produces a native app under `src-tauri/target/release/bundle/`. The delivered Apple silicon app is at `work/desktop-packages/Lumen-Tauri/Lumen.app`, with the same normal release also copied to the previous repo-local launcher path. It needs no preview server. Enable optional global capture in Settings; **Capture → Open document or photo** opens reviewable capture.

Tauri, Electron and the browser have separate profiles. This delivery transferred the existing Electron workspace through a validated complete backup and compared the normal Tauri export exactly. Future moves still require an explicit backup/restore into an empty target. The original Electron profile and recovery app remain available; there is no synchronization. On macOS the package command seals the local app ad hoc and verifies it; it is not Developer ID signed or notarized and has not been installed in Applications. [Delivery, preservation checks and limits](docs/SORTING-TAURI-2026-11-06.md). The `desktop:electron` scripts retain the fallback shell.

The [learner quiz-flow delivery](docs/LEARNER-QUIZ-FLOW-2026-11-07.md) adds direct practice/test setup across collections, searchable past results, filtered answer review and incomplete-submission confirmation. The full nine-format flow was checked in WKWebView with synthetic data; it does not establish clinical content quality or calibrated adaptive mastery.

### Read lessons from a local folder

In the desktop app, choose **Lesson reader → Link lesson folder**. Browse subfolders and open a Markdown lesson. Lumen resumes the last lesson on launch, and edits saved to the file on disk appear in the reader. The Chinese reading aid starts enabled and honors the lesson’s explicit pinyin and meaning annotations. Use **A−** and **A+** to adjust the reading size. **Focus view** hides workspace navigation and **Esc** brings it back.

On macOS, a shell-capable agent can link a folder and open a lesson directly using the repo-local launcher. Wait for the initial folder link before sending the first open.

```sh
./scripts/lumen link "/absolute/path/to/Lessons"
./scripts/lumen open "/absolute/path/to/Lessons/lesson.md"
```

An open request targets a Markdown file in the linked folder. The command dispatches to the desktop app and works when Lumen is already running. macOS may ask for access when the linked folder is under Documents, including after an ad-hoc update. The folder remains the owner of the lesson files, so back it up alongside the Lumen workspace. [Folder reader delivery and verification](docs/FOLDER-READER-2026-11-09.md).

## Start studying

1. Choose **Create set**, enter a title and two or three term/definition cards, then **Study set**.
2. Use Flashcards, Learn, Test, Write, Spell or Match. Session state and responses save automatically. The overview and set page resume unfinished sessions.
3. Use **Settings & backup → Download complete backup** (a `.lumen.zip`) regularly. Restore into an empty profile for an exact restoration; overlapping object IDs are refused. A restore adds the backup's objects and keeps the current preferences and AI configuration; tick "Also use this backup's preferences and AI settings" only when restoring your own backup and you want those settings back too.

Images can be PNG, JPEG, GIF or WebP, up to 10 MB each. Use Markdown for rich text, fenced code blocks, and `$...$` / `$$...$$` for math. Local image attachments remain in backups. External Markdown images are not automatically fetched.

Flexible checking normalizes case and whitespace, plus optional ending sentence punctuation in ordinary prose. It preserves internal punctuation, decimal points, operators and numeric/code meaning. Strict checking compares exact characters. Alternate answers apply to the definition side. Ambiguous repeated prompts accept the distinct answers represented by that prompt instead of inventing an arbitrary choice mapping.

## Sources and courses

Sources & notes accepts PDF, Word (.docx), Markdown, plain text, code and CSV/TSV files, pasted originals and explicit links. PDF and Word extraction runs on this device, with a preview before preservation. PDFs retain real page numbers; Word imports retain text without assigned pagination. Originals are downloadable unchanged. Scans need OCR elsewhere, and extraction does not reproduce images, layout or formulas reliably. A folder inventory reads only the folder you select and does not copy files until you select one. Lumen never writes back to it. Original file bytes and each imported revision are preserved. Notes and AI drafts autosave separately from originals, retain source revision references, and can become editable cards.

Courses connect a source, an objective, a set and a production activity. Original demonstrations use calculus, code tracing, source comparison and Chinese vocabulary. Numeric responses and exact code output are checked by the deterministic engine. Arguments stay pending until learner review; that review is distinguished from deterministic correctness. Reading and “I studied this” do not prove mastery. Both card retrieval and checked course activities schedule later reviews. Review dates persist through backups and reloads.

See [document intake and verification](docs/DOCUMENT-INTAKE.md) for limits, page-linked notes/cards, offline behavior and portable metadata.

## Question collections and assessments

Create questions from a source passage, or open **Question collections** to author standalone single-choice/multiple-response items with deliberate keys, option rationales, explanations and hints. Review/save, then practice, configure a test, resume unfinished responses, inspect raw scores/history, Practice Missed and Practice Due. Test feedback stays closed until submission; source edits cannot rewrite old results. **Draft question collection** in Learning studio generates into these same reviewable objects through the existing optional provider route. Manual use works without AI. See [assessment contracts and G1–G4 evidence](docs/ASSESSMENT.md). Actual EMT content quality needs review against the learner's source material.

### Practice quizzes (EMT-Basic work)

"Practice quizzes" is a dedicated runner and builder: one question per screen, instant or exam mode, keyboard answers, flags and a review screen, a resumable timer, domain summary and "Practice missed". Items carry a status (draft, reviewed, verified, disputed, retired), NREMT domain, AAOS chapter, jurisdiction and target; coverage, a blueprint-weighted quiz and a 70-120 item, 120-minute mock exam use only reviewed or verified national items. Options-table, build-list, ordering, fill-in-the-blank and calculation (number, tolerance, unit) formats are supported, plus a per-question note and highlight saved with the run, a star that persists with the question ("Starred only" quiz), shared case stems and image stems with alt text. Imported and generated questions always arrive as drafts with an unconfirmed key; you confirm the key against the cited passage. Draft importers live in `scripts/import/emt/` and write only to git-ignored `work/`. No readiness score or pass prediction exists. See [the delivery note](docs/EMT-QUIZ-IMPLEMENTATION-2026-10-22.md); the proof is `scripts/verify/emt-quiz-proof.mjs` (needs `EMT_PROOF_OUT=work/emt-proof npx vitest run src/emt-proof-fixture.test.ts` first).

## Optional AI learning studio

Disabled by default. Configure compatible local chat servers or the optional local credential gateway for an explicitly chosen remote provider. Choose capabilities and per-action routes; private learning does not require one global provider. Source, objective and set buttons open selected context in Learning studio.

Search saved material, choose passages/notes/attempts/preferences, inspect the exact JSON, then send. Explain, hint, ask questions, propose revisions, critique curricula or draft practice/learning paths. Output stays in an editable artifact with provider/model/time, original response, selected source revisions and review state. Review and accept to create ordinary notes, sets or courses. Generated activities use only the implemented primitive registry; no executable model code or learning evidence is created by acceptance.

Credentials stay in the optional gateway's server environment. No remote request is automatic. See [AI-native workflow, schema and scope](docs/AI-NATIVE.md) for setup, privacy policies, verified paths and remaining modality/runtime extensions.

## Verification

`npm test` checks grading, scheduling, distractors, matching solvability, import parsing, backup validation and objective evidence. `npm run build` performs strict TypeScript checking, production bundling and precache generation.

The browser proof scripts in `scripts/verify/` are development verification tools, not app features. Run the production preview first, then `node scripts/verify/browser-proof.mjs` followed by `node scripts/verify/edge-proof.mjs`. They require an existing Chrome at the macOS application path. The optional ownership proof deliberately increments the local package patch version and rebuilds the app to test cache updates. They use isolated profiles and synthetic data. Their current results and screenshots are in `outputs/`. Read `outputs/VERIFICATION.md` for exact tested scope and remaining limits.

## Ownership and limitations

The browser candidate stores the workspace in IndexedDB database `lumen-learning-v2` (schema v2, 2026-10-17): one record per object, history entry and review, with images and uploaded originals as content-addressed blobs. A save writes only changed records in one transaction, and a generation counter refuses concurrent-tab overwrites. Backups are `.lumen.zip` files (manifest plus media); v1 JSON backups still restore. Drafts remain visible after a failed save and can be exported. Changes are debounced by 250 ms; watch the save bar before closing. One-step undo is available for ordinary content changes. Interrupted or failed writes leave the prior committed workspace intact. See [architecture](ARCHITECTURE.md) and [schema v2 results](docs/A2-STORAGE-BASELINE.md).

The browser application now also has an optional locally packaged desktop trial; it is not globally installed or deployed. Additional document formats, OCR, external synchronization/write-back, nested curriculum editing, executable notebooks, arbitrary diagrams and additional response formats remain future work. The current code-prediction activity does not execute arbitrary code. Local reminders are immediate browser notifications, not a background recurring scheduler. AI now supports contextual text/structured generation and a remote credential boundary; non-text provider workflows and additional learning runtimes remain future extensions.

The [current overall plan](ROADMAP.md) integrates the course graph, representation generators, artifact workbench, Anki bridge and selective public-harness mechanisms, including [reconciled scout findings](ROADMAP.md#feature-scout-reconciliation), [planned UI flows](ROADMAP.md#ui-flows-and-product-quality) and [course-centered UI, optional desktop features and visual character](ROADMAP.md#course-centered-ui-desktop-features-and-visual-character). T1-T5 were subsequently implemented within their documented bounds; broader implementation remains on hold; see [planned contracts](docs/SCHEMA-V2-DESIGN.md#planned-course-artifact-and-evidence-contracts), [initial research](docs/PLAN-REVIEW-2026-10-20.md), [feature-scout evidence](docs/FEATURE-SCOUT-2026-10-20.md) and [Tartan/design scouting](docs/TARTAN-COMPARISON-2026-10-21.md#planning-integration-and-design-scouting) and the [EMT-Basic quiz plan](docs/EMT-QUIZ-PLAN-2026-10-22.md) (ROADMAP E1-E8). The delivered desktop uses Tauri 2; it is locally packaged and separately profiled, not globally installed. Electron remains a recovery route.
