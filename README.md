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

## Start studying

1. Choose **Create set**, enter a title and two or three term/definition cards, then **Study set**.
2. Use Flashcards, Learn, Test, Write, Spell or Match. Session state and responses save automatically. The overview and set page resume unfinished sessions.
3. Use **Settings & backup → Download complete backup** regularly. Restore into an empty profile for an exact restoration; overlapping object IDs are refused. A restore adds the backup's objects and keeps the current preferences and AI configuration; tick "Also use this backup's preferences and AI settings" only when restoring your own backup and you want those settings back too.

Images can be PNG, JPEG, GIF or WebP, up to 10 MB each. Use Markdown for rich text, fenced code blocks, and `$...$` / `$$...$$` for math. Local image attachments remain in backups. External Markdown images are not automatically fetched.

Flexible checking normalizes case and whitespace, plus optional ending sentence punctuation in ordinary prose. It preserves internal punctuation, decimal points, operators and numeric/code meaning. Strict checking compares exact characters. Alternate answers apply to the definition side. Ambiguous repeated prompts accept the distinct answers represented by that prompt instead of inventing an arbitrary choice mapping.

## Sources and courses

Sources & notes accepts PDF, Word (.docx), Markdown, plain text, code and CSV/TSV files, pasted originals and explicit links. PDF and Word extraction runs on this device, with a preview before preservation. PDFs retain real page numbers; Word imports retain text without assigned pagination. Originals are downloadable unchanged. Scans need OCR elsewhere, and extraction does not reproduce images, layout or formulas reliably. A folder inventory reads only the folder you select and does not copy files until you select one. Lumen never writes back to it. Original file bytes and each imported revision are preserved. Notes and AI drafts autosave separately from originals, retain source revision references, and can become editable cards.

Courses connect a source, an objective, a set and a production activity. Original demonstrations use calculus, code tracing, source comparison and Chinese vocabulary. Numeric responses and exact code output are checked by the deterministic engine. Arguments stay pending until learner review; that review is distinguished from deterministic correctness. Reading and “I studied this” do not prove mastery. Both card retrieval and checked course activities schedule later reviews. Review dates persist through backups and reloads.

See [document intake and verification](docs/DOCUMENT-INTAKE.md) for limits, page-linked notes/cards, offline behavior and portable metadata.

## Question collections and assessments

Create questions from a source passage, or open **Question collections** to author standalone single-choice/multiple-response items with deliberate keys, option rationales, explanations and hints. Review/save, then practice, configure a test, resume unfinished responses, inspect raw scores/history, Practice Missed and Practice Due. Test feedback stays closed until submission; source edits cannot rewrite old results. **Draft question collection** in Learning studio generates into these same reviewable objects through the existing optional provider route. Manual use works without AI. See [assessment contracts and G1–G4 evidence](docs/ASSESSMENT.md). Actual EMT content quality needs review against the learner's source material.

## Optional AI learning studio

Disabled by default. Configure compatible local chat servers or the optional local credential gateway for an explicitly chosen remote provider. Choose capabilities and per-action routes; private learning does not require one global provider. Source, objective and set buttons open selected context in Learning studio.

Search saved material, choose passages/notes/attempts/preferences, inspect the exact JSON, then send. Explain, hint, ask questions, propose revisions, critique curricula or draft practice/learning paths. Output stays in an editable artifact with provider/model/time, original response, selected source revisions and review state. Review and accept to create ordinary notes, sets or courses. Generated activities use only the implemented primitive registry; no executable model code or learning evidence is created by acceptance.

Credentials stay in the optional gateway's server environment. No remote request is automatic. See [AI-native workflow, schema and scope](docs/AI-NATIVE.md) for setup, privacy policies, verified paths and remaining modality/runtime extensions.

## Verification

`npm test` checks grading, scheduling, distractors, matching solvability, import parsing, backup validation and objective evidence. `npm run build` performs strict TypeScript checking, production bundling and precache generation.

The browser proof scripts in `scripts/verify/` are development verification tools, not app features. Run the production preview first, then `node scripts/verify/browser-proof.mjs` followed by `node scripts/verify/edge-proof.mjs`. They require an existing Chrome at the macOS application path. The optional ownership proof deliberately increments the local package patch version and rebuilds the app to test cache updates. They use isolated profiles and synthetic data. Their current results and screenshots are in `outputs/`. Read `outputs/VERIFICATION.md` for exact tested scope and remaining limits.

## Ownership and limitations

The browser candidate stores the workspace in one IndexedDB transaction, with a generation counter that refuses concurrent-tab overwrites. Drafts remain visible after a failed save and can be exported. Changes are debounced by 250 ms; watch the save bar before closing. One-step undo is available for ordinary content changes. Interrupted or failed writes leave the prior committed workspace intact.

This is a local browser application, not an installed desktop app or a deployed site. Additional document formats, OCR, external synchronization/write-back, nested curriculum editing, executable notebooks, arbitrary diagrams and additional response formats remain future work. The current code-prediction activity does not execute arbitrary code. Local reminders are immediate browser notifications, not a background recurring scheduler. AI now supports contextual text/structured generation and a remote credential boundary; non-text provider workflows and additional learning runtimes remain future extensions.
