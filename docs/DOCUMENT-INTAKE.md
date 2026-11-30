# Local document intake, October 12, 2026

The earlier source adapter rejected PDF and Word files. This extension completes the next document-intake slice in `ONE-SHOT-PROMPT.md` (sources and durable authored work), `START-PROMPT.md` Stage 2 and `FULL-LEARNING-WORKSPACE-BRIEF.md` sections 3, 8, 9, 34 and 36. It preserves the direct study workflow and the existing IndexedDB authority.

## Requirement-to-workflow checklist

| ID | Required learner task | Working route / persisted authority | Acceptance |
|---|---|---|---|
| DOC1 | Bring text-bearing PDF and common Word material | Sources & notes → Add source → choose PDF or `.docx` → review → Preserve document source | Real PDF.js / Mammoth extraction, readable preview, original-byte equality and download |
| DOC2 | Keep real location and revision context | PDF page selector → selected highlight → note → card → study → Return to source | Exact page and old revision survive later replacement; Word receives no invented page number |
| DOC3 | Recover from failed or interrupted imports | Cancel document reading / Cancel import; error remains visible; retry with another file | Preview/cancel, malformed PDF/DOCX, image-only PDF, empty file, legacy `.doc`, 20 MB file bound and 500-page PDF bound leave saved work unchanged |
| DOC4 | Retain ownership across restart and backup | Download original / Export extracted text / note Markdown / Settings → complete backup | Unicode Word text reopens; exact full restoration into a cleared fresh browser profile includes bytes, revisions, extraction maps and note/card page references |
| DOC5 | Work locally on desktop and phone | Dedicated extraction worker, live progress, cancel; production service-worker precache | 390px reader without horizontal overflow; PDF and DOCX imports work with Chrome networking disabled; no external requests in the synthetic journey |

Existing folder inventory recognizes the new extensions but copies only the file explicitly selected. Search of current PDF text opens the first page containing the query. Optional AI receives the selected PDF page or passage through the existing exact-context preview; imported material is never sent automatically.

## Implementation and portable data

`documents.ts` reads selected files and preserves exact bytes as the existing data URL original. `document-worker.ts` extracts document text off the main thread. PDF.js provides actual sequential page numbers and available title/author metadata. Mammoth extracts raw Word text, with filename as the fallback title. Document text is rendered literally, preserving operators and `$` characters rather than treating the extraction as learner-authored Markdown.

PDF revisions add `extraction: {adapter: "pdfjs", version, warnings, pages: [{number, text}]}`. Word revisions add `extraction: {adapter: "mammoth", version, warnings}` without `pages`. Notes and cards optionally add `sourcePage`. Revision IDs, original bytes, old notes and histories are preserved. Nested backup validation checks adapter/page shape, sequential page numbers, correspondence with combined extracted text and page citations against available revisions. Missing source references remain exportable.

This is an additive extension of schema/backup version 1. Older backups without these fields remain supported. No destructive migration runs. Export a full backup before rolling back to an older build: older validators do not guarantee retention of new metadata. Files are limited to 20 MB, PDF imports to 500 pages, extracted document text to two million characters and worker processing to 60 seconds. Oversized input needs splitting. Cancellation terminates the worker without adding a source. Acceptance enters the existing atomic/debounced storage path; failures retain the current exportable workspace draft.

The adapters and their worker scripts are bundled locally and precached with the production build. They do not need a CDN, account, API key or model. Libraries follow the primary [PDF.js API](https://mozilla.github.io/pdf.js/api/draft/module-pdfjsLib.html) and [Mammoth raw-text API](https://github.com/mwilliamson/mammoth.js#extracting-raw-text). Licenses are included in `THIRD-PARTY-NOTICES.md`.

## Verification

Before edits, the existing 22 tests and all 17 main browser workflows passed in an isolated synthetic profile. That baseline was saved in ignored `work/intake-baseline/` to avoid replacing earlier verification artifacts.

Twenty-five focused tests passed; the production build passed. Twelve document journeys and all 17 foundation browser workflows passed in their recorded slices. The final checks are `npm test`, `npm run build`, `scripts/verify/documents-proof.mjs` and a main-browser replay. The document proof uses actual generated synthetic PDF/DOCX bytes, real extraction libraries, the production preview, separate on-disk Chrome profiles, exact-byte original downloads, offline networking and full backup restoration. Current results are in `outputs/documents-verification.json`; the final foundation replay is in `outputs/documents-foundation-verification.json`. `outputs/lumen-document-phone.png` records the narrow reader; `outputs/lumen-document-reader.png` shows the page and revision reader. No real learner material or browser profile was used.

## Remaining limits

This slice does not complete the entire learning-workspace brief. OCR, legacy `.doc`, slide-file adapters, full original-layout rendering, executable notebooks, deeper curriculum editing and external-root synchronization remain separate work. PDF text order, formulas and tables can be imperfect; blank or scanned pages are named explicitly. Word pagination varies with layout and is deliberately absent. Download the preserved original to inspect visual content. Password-protected PDFs require an unlocked copy. Synthetic fixtures verify integration and ownership, not accuracy across arbitrary books, human accessibility acceptance or instructional quality.

Source changes are locally implemented, built and browser-verified within the recorded slice. They are not committed, pushed, deployed or human-accepted.
