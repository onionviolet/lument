# Lumen: current project owner

Current state only. Dated delivery history lives in [PROJECT-HISTORY-2026-11-07.md](docs/PROJECT-HISTORY-2026-11-07.md); each delivery doc under `docs/` owns its own evidence and limits. `ROADMAP.md` owns sequence, `ARCHITECTURE.md` and `README.md` describe the implementation, and `ONE-SHOT-PROMPT.md` with the three original briefs owns the full product contract.

## Current state (reconciled November 7, 2026)

| Area | State | Evidence reached |
|---|---|---|
| Source tree | Study, grouped decks, course graph overlay, shared course practice, note-first library, EMT chapter practice, category sorting (drag/tap), study sheets, Tauri 2 shell | Source plus tests, below |
| Unit tests | 321 passed, 2 optional fixture skips (41 files) | Run on the current tree, 2026-11-07 |
| Build | `npm run build` passes | Run on the current tree, 2026-11-07 |
| Browser proof | `npm run proof`: 42 of 42 EMT quiz-flow checks on its own port, synthetic data | Run on the current tree, 2026-11-07 |
| Practice reports | Missed-question practice for any course, tried/not-tried filter, per-topic progress tables with CSV. [Sourced comparison](docs/ALBERT-PARITY-2026-11-07.md): toward Albert-style practice, not parity | Source, tests, synthetic browser proof, 2026-11-07. Not human-reviewed |
| Accessibility scan | axe-core (WCAG 2 A/AA) over 9 pages in desktop light, desktop dark and phone layouts: 0 violations after fixing 4 findings (icon-only Create set, command palette label, scrollable folder list). One keyboard-only quiz run. `npm run proof` runs it | Synthetic browser scan, 2026-11-07. Automated rules only: no screen-reader or human review, and category sort, tables and Study flows are not keyboard-run here |
| Folder backups (desktop) | Choose a folder in Settings; one complete backup per day while the app is open, new file each time, never overwritten or deleted by Lumen. Rust commands plus scheduler | Source, 4 unit tests, `cargo check`, and a native proof-build run in the real WKWebView (9 checks, isolated profile, 2026-11-07). **Not in the packaged app**: `work/desktop-packages/Lumen-Tauri/Lumen.app` was not rebuilt, and the folder picker dialog itself was replaced by an env override in the proof build |
| Anki export | Export for Anki on a study set (text-import file, card ID as GUID, math converted). [Delivery](docs/ANKI-EXPORT-2026-11-07.md) | Source, 7 unit tests, synthetic browser download check. Never imported into a real Anki profile |
| Backup nudge | Save bar shows the last-backup age after 7 days (or when none is recorded and the learner has content); Settings shows it always. Per-device `localStorage`, not in backups | Source, 5 unit tests, browser proof, 2026-11-07. Not run in the packaged desktop app |
| Desktop | Tauri app at `work/desktop-packages/Lumen-Tauri/Lumen.app`; Electron kept as a recovery route only | [Tauri delivery](docs/SORTING-TAURI-2026-11-06.md), dated 2026-11-06. Not re-inspected on 2026-11-07 |
| Learner data | Tauri export equaled the Electron workspace on 2026-11-06 (384 questions, 229 sources, no missing media) | Same dated record. No live store was inspected on 2026-11-07 |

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
