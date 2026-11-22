# Lumen: current project owner

Current state only. Dated delivery history lives in [PROJECT-HISTORY-2026-11-07.md](docs/PROJECT-HISTORY-2026-11-07.md); each delivery doc under `docs/` owns its own evidence and limits. `ROADMAP.md` owns sequence, `ARCHITECTURE.md` and `README.md` describe the implementation, and `ONE-SHOT-PROMPT.md` with the three original briefs owns the full product contract.

## Current state

| Area | State | Evidence reached |
|---|---|---|
| Current desktop rollout | Awaited confirmations, library organizing and Recently deleted, lesson outline and reading display, agent set bridge, and course-scoped MCP PDF intake | [November 18 delivery and checks](docs/DESKTOP-READER-MCP-2026-11-18.md). Installed normal Tauri app and verified POL 1005 resume in the learner profile. CHIN 3101 course and MCP configured. Native Markdown open awaits macOS Documents access. |
| Source tree | Study, grouped decks, course graph overlay, shared course practice, note-first library, EMT chapter practice, category sorting (drag/tap), study sheets, Tauri 2 shell | Source plus tests, below |
| Unit tests | 493 passed, 3 optional fixture skips | Run on the combined desktop and reading intake tree, 2026-11-18 |
| Build | `npm run build` passes | Run on the combined desktop and reading intake tree, 2026-11-18 |
| Browser proof | 42 of 42 EMT quiz-flow checks and 11 reader checks, on separate proof ports with synthetic data | Combined tree, 2026-11-18 |
| Learner quiz flow | Direct cross-subject picker with topic counts, searchable past results, filtered answer review, question navigator and incomplete-test confirmation; fixed native test-resume route. [Delivery and remaining Albert gaps](docs/LEARNER-QUIZ-FLOW-2026-11-07.md) | Source, tests, 42 browser checks, 8 full native journeys across all 9 formats, native mouse/tap and exact backup comparison; packaged locally, 2026-11-07 |
| Practice reports | Missed-question practice for any course, tried/not-tried filter, per-topic progress tables with CSV. [Sourced comparison](docs/ALBERT-PARITY-2026-11-07.md): toward Albert-style practice, not parity | Source, tests, synthetic browser proof, 2026-11-07. Not human-reviewed; included in the refreshed normal desktop package |
| Accessibility scan | axe-core (WCAG 2 A/AA) over 9 pages in desktop light, desktop dark and phone layouts: 0 violations after fixing 4 findings (icon-only Create set, command palette label, scrollable folder list). One keyboard-only quiz run. `npm run proof` runs it | Synthetic browser scan, 2026-11-07. Automated rules only: no screen-reader or human review, and category sort, tables and Study flows are not keyboard-run here |
| Folder reader (desktop) | Link one local Markdown folder, browse subfolders, reopen the last lesson, and refresh from disk with authored Mandarin glosses. Mac launcher supports direct cold and warm file opens. | Native WKWebView proof with the actual CHIN L18 file and a private fixture copy, November 9. [Delivery and limits](docs/FOLDER-READER-2026-11-09.md) |
| Source reader | Chinese word cards (hover glance, click to pin, Escape), one Cmd/Ctrl +/-/0 zoom across readers, a reader bar with PDF page jump and focus view, assigned-reading progress, and menus that close on an outside press or Escape. [Options](docs/READER-OPTIONS-2026-11-09.md) | Source, unit tests, and `node scripts/verify/reader-proof.mjs` (9 checks, synthetic PDF and Chinese text, port 5195, after `npm run build`), 2026-11-14. Browser only for those. November 15 adds star-to-review marks with a Starred-only filter, Listen with voice and speed pickers, column vocabulary lists and a pinned card placed to cover the fewest words: 439 unit tests, build, a synthetic browser check, then packaged and installed to `work/desktop-packages/Lumen-Tauri/Lumen.app` with identical before/after data digests (`work/vocab-reader-rollout-2026-11-15/`, previous app in its `recovery/`). Not inspected in the native window; speech not heard. The richer cards add textbook vocabulary and examples from matching lesson notes, with full dictionary entries on pin. [Companion rules and coverage](docs/FOLDER-READER-2026-11-09.md#richer-mandarin-word-cards-november-15). 439 tests, build and 11 browser checks on the richer card tree |
| Folder backups (desktop) | Choose a folder in Settings; one complete backup per day while the app is open, new file each time, never overwritten or deleted by Lumen. Rust commands plus scheduler | Source, 4 unit tests, `cargo check`, and a native proof-build run in the real WKWebView (9 checks, isolated profile, 2026-11-07). Included in the refreshed package; the folder picker dialog itself was replaced by an env override in the original proof build |
| Anki export | Export for Anki on a study set (text-import file, card ID as GUID, math converted). [Delivery](docs/ANKI-EXPORT-2026-11-07.md) | Source, 7 unit tests, synthetic browser download check. Never imported into a real Anki profile |
| Backup nudge | Save bar shows the last-backup age after 7 days (or when none is recorded and the learner has content); Settings shows it always. Per-device `localStorage`, not in backups | Source, 5 unit tests, browser proof, 2026-11-07. Included in the refreshed package; native Settings displayed the last-backup state |
| Desktop | Tauri app at `work/desktop-packages/Lumen-Tauri/Lumen.app`; Electron kept as a recovery route only | [Normal desktop rollout](docs/DESKTOP-READER-MCP-2026-11-18.md#normal-desktop-rollout), ad-hoc seal verified. Previous bundle and closed profile retained. |
| Learner data | Normal Tauri pre/post update exports match exactly (384 questions, 3 saved runs, 229 sources, no missing media) | Native export comparison, 2026-11-07; recovery backup and previous app retained |

The browser origin is `http://127.0.0.1:5173/` and must not change silently. Check for an existing process before starting a server. `npm run dev` and `npm run preview` use it; proofs use their own ports.

## Not done

- **Human acceptance** (usability, assistive technology) is deferred by the user for now. Independent clinical review of EMT content is also open. Fixture or model output is not verified clinical content.
- **Course graph (O5):** the M1 identity and revision contract exists as the note-backed overlay (stable IDs, immutable revisions, source-revision binding, validation, repair). First-class records in `model.ts`/`db.ts` are deferred until a consumer needs them: importing Anki observations against objectives, cross-course queries, or the artifact workbench. That migration will need a backup before opening `127.0.0.1:5173`.
- **Not built:** the full course graph (M1/M2), the artifact workbench and general representation runtime, the rest of the Anki bridge (V5: observations, links, scheduling; export only exists), full Albert platform parity, voice and teach-back.
- **Stale proofs:** `browser-proof.mjs` and `edge-proof.mjs` read the v1 IndexedDB and have hung since schema v2 (`AGENTS.md`); `assessment-proof.mjs` was listed as stale in the October 26 review and was not rechecked. None is evidence. Use `npm run proof`. Other `scripts/verify/*proof*.mjs` files are dated, single-feature proofs; rerun one only for the feature it covers.
- **Open decisions** (from the October 26 review, still unresolved): Q2, whether an imported draft file may carry a source-review attestation that lets an agent-keyed item reach `reviewed` (today it can); Q3, whether the default blueprint quiz stays strict about tagged items (untagged libraries cannot start it).

## Authorization

Work in this repo authorizes no push, publication, paid-provider enablement, global installation or real learner-data migration. Local commits on this branch were authorized on 2026-11-07 for splitting the combined uncommitted tree into groups; nothing is pushed, and `main` remains 37 commits ahead of `origin/main`. Real learner data, credentials, browser profiles and backups stay out of Git. Do not run `scripts/import/` against real Itembank folders without direction.

## Checks

`npm test`, then `npm run build`, then `npm run proof` for the browser flows. A test count proves only its own slice. Desktop packaging (`npm run desktop:package`) needs Rust and the native build tools; do not package the `proof` feature for learner use.

## Product contract

Lumen turns material into practice: bring in sources, link them to objectives, study with cards and questions, get source-backed feedback, return later and export everything. Preserve existing studying, source provenance, portable backups and history. Quick sets must stay useful without a course, an agent or AI. Optional AI stays off unless the learner enables a configured provider, and nothing it produces counts as reviewed until the learner reviews it. Teaching requirements live in `docs/TEACHING-GUIDANCE.md`. Do not consult the old Itembank repo or provider memories for product direction without later user instruction.
