# Lumen: current project owner

## Study scrolling and return, November 2, 2026

[Study reconciliation](docs/STUDY-SCROLL-RECONCILIATION-2026-11-02.md) records the user-authorized subsection collapse, return focus/position, subject-aware search, Continue area and responsive sticky toolbar. Full-tree tests/build and independently staged tests/build/browser checks pass. Delivered in the repo-local desktop app with exact workspace/media preservation; human acceptance remains open. Commit/push authorized for this task; unrelated local work preserved. Installed app contains the combined local tree, not only this commit.

## Working root

`/Users/weiwei/code/lumen` is the dedicated local project and Git repository created on 2026-10-12. It contains the working Lumen 0.1.1 foundation from the fresh launch. The generated launch workspace is preserved as a historical copy; continue product development here. No commit or remote was created during repository setup.

The app uses `http://127.0.0.1:5173/` as its stable browser origin. Moving source files does not move or clear browser data. Do not change the origin silently. The preview is now served from this repository at that same origin. Check the existing process before starting another server on the same port. Do not run a second port and misinterpret its empty store as lost data.

## Product contract and continuation

Read `ONE-SHOT-PROMPT.md` for the requested full implementation run. Its product inputs are the original `START-PROMPT.md`, `ORIGINAL-QUIZLET-PROMPT.md`, and `FULL-LEARNING-WORKSPACE-BRIEF.md`. Their references to Itembank describe the vision; this application's name is Lumen. Do not consult or modify the old Itembank repository, real learner files or its automations without later user direction.

`outputs/VERIFICATION.md` and the accompanying JSON records describe dated, bounded launch evidence. They are not proof of future changes or human acceptance. `ROADMAP.md` owns the current integrated plan and sequence; it does not remove anything required by the full product briefs. `README.md` and `ARCHITECTURE.md` describe the present implementation.

**Current instruction, 2026-10-21: implement the selected T1-T5 course UI, capture, desktop and visual/interactive pieces.** The user's later “Implement those pieces accordingly” supersedes the earlier planning hold for this bounded extension. It does not authorize the entire original autonomous implementation prompt. Broader V4/V5, general artifact workbench, OCR/EMT question absorption, harness adoption and external synchronization remain planned. `ROADMAP.md` owns sequencing; [the implementation record](docs/COURSE-WORKSPACE-IMPLEMENTATION-2026-10-21.md) owns this extension's delivered behavior, verification and limits. No commit, push, publication, paid-provider enablement, global installation or real learner-data migration is authorized.

## Current category-sorting authorization, October 26, 2026

The user authorized category-sorting drag-and-drop, guideline-backed EMT items with wrong-placement explanations, and saving reusable exam-target/absorption standards. Written responses are low priority for NREMT preparation. [Assessment intake standards](docs/ASSESSMENT-INTAKE-STANDARDS.md) own this durable direction; [category-sorting delivery](docs/CATEGORY-SORT-2026-10-26.md) owns the bounded implementation, checks and limits. This does not authorize unrelated roadmap work, commits, pushes or publication.

## Optional material cleanup, October 26, 2026

The user subsequently requested deleting low-value written/paragraph-card material across subjects and saving useful content in better forms. [Cleanup record](docs/OPTIONAL-MATERIAL-CLEANUP-2026-10-26.md) owns the applied removals, exact-text CS reference conversion, preservation checks and recovery packages. [Intake standards](docs/ASSESSMENT-INTAKE-STANDARDS.md) now distinguish concise retrieval cards from reference/lesson prose. Sources, quizzes, coding activities and learner history remain preserved.

## Setup state

The source, lockfile, original briefs, build/verification scripts and synthetic verification artifacts were copied here. Dependencies, browser test profiles, caches, generated builds and archived ZIPs were not copied. Dependencies have now been installed from the lockfile, all 14 focused tests passed, and the production build passed. The installed dependencies, generated build and cache are ignored by Git. This setup does not authorize commits, pushes, publication, paid providers or global installations.

## Codex sidebar registration

Pending manual addition of this folder. The project-list connector has no add-project operation, and the native computer-control tool explicitly denies access to Codex itself. This limitation does not prevent the repository from being opened or used as a normal local project. No internal app settings were edited to bypass that restriction.

## AI-native extension, 2026-10-12

`AI-NATIVE-BRIEF.md` preserves the later AI-native request verbatim. `docs/AI-NATIVE.md` maps its implementation and retained extension scope. The existing app now has a Learning studio with capability routing, explicit context, durable reviewed artifacts and validated generated study/course objects. Use the current verification records for exact evidence; fixture transport is not model quality. No remote provider, credential, commit or publication was enabled.

## Current Git connection and document intake, 2026-10-12

This checkout now has `origin` at `https://github.com/onionviolet/lument`, and `main` tracks `origin/main` at `227a9b8`. GitHub HTTPS authentication was verified as `onionviolet`; the credential is in the macOS keyring. The repository-local helper executable is in ignored `work/github-cli/gh`. Keep it when clearing build/test files in `work`, or reconfigure the helper before removing it. No new commit or push was made during this connection or the document-intake extension. Nine preexisting local differences were retained.

PDF and Word (.docx) source intake extends the existing originals/revisions/notes path. See `docs/DOCUMENT-INTAKE.md` for the requirement-to-workflow checklist, verified behavior and limits. Broader unfinished curriculum, external-note reuse and interaction requirements remain in the original briefs and roadmap.

## Bounded assessment release, 2026-10-13

Source-grounded authored and reviewed generated single-choice/multiple-response collections are implemented. The authorized packet G1–G4 passed isolated learner journeys, including frozen histories, assistance-aware return, exact old/new restore, save conflicts, timed resume and production offline completion. [Assessment owner, contracts and evidence](docs/ASSESSMENT.md) gives the bounded state and remaining human gates. Optional AI remains off unless the learner enables a configured provider; fixture proof is not EMT/model quality. Existing studying, scalar numeric/prediction and pending arguments remain preserved. This does not finish the broad original product vision. No commit, push or deployment.

Execution unit `assessment-01` completed in `01a133e3-7cdf-7322-aeea-88bc9f23fe08`; chain stops at G1–G4, with no successor dispatch. Preview serves the final local build at the stable origin.

## Current state, 2026-10-20

- **Git:** `main` is 37 commits ahead of `origin/main` (`onionviolet/lument`), none pushed. Latest work: schema v2 (per-record IndexedDB, blob media, `.lumen.zip` backups) in `b604392`, results in `1f3d546`. Earlier notes above that say no commit was made describe the 2026-10-12 setup and are historical.
- **Current plan:** `ROADMAP.md` M1-M5 integrates V4 course graph, reusable versioned artifacts, representation generators/workbench, evidence projection and V5 Anki bridge. C1-C10 and H0-H6 retain the capability/harness routes; scout S1-S5 now refine those existing owners, and UX1-UX5 define the planned UI flows. V4/V5, interactive artifacts and these UI extensions are not implemented. The October 16 gap map and October 20 research reports preserve dated evidence; the roadmap owns sequencing. Anki schedules linked cards long-term; Lumen owns other activities and local quick practice.
- **Uncommitted:** modified `AGENTS.md`, `PROJECT.md`, `README.md`, `ROADMAP.md` and planning/routing documents under `docs/`; the October 20 review/scout reports and `scripts/import/` plus `scripts/fixtures/itembank/` are untracked. The importer `scripts/import/itembank-to-lumen.mjs` reads Itembank course folders read-only and writes a Lumen v1 backup to a Git-ignored path. Its origin is not recorded here; treat it as unreviewed. It does not reopen the "do not consult Itembank for product direction" rule above, and real Itembank folders still need your direction before any run.
- **Data origin:** the real-data browser origin (`http://127.0.0.1:5173/`) has not been migrated to schema v2. The v1 database is left untouched by the migration, but download a backup before the first load of a v2 build there.
- **Checks:** `npm test` then `npm run build`. Dated browser evidence lives in `outputs/`; re-run it for any changed behavior.
- **Codex sidebar registration** (above) is still pending manual addition.

## Planning integration, 2026-10-20

The user approved adding the reviewed capabilities to the plan, explicitly withholding implementation. `ROADMAP.md` now connects them through five milestones; `docs/SCHEMA-V2-DESIGN.md` defines the planned content, run, evidence, backup and Anki boundaries. `docs/PLAN-REVIEW-2026-10-20.md` preserves the initial findings and public-harness comparison. The plan makes graph identity/version contracts first, permits V5 after those contracts without waiting for every renderer, and brings one daily course loop forward. It does not replace the full product contract with that first slice.

At the user's subsequent request, the completed `docs/FEATURE-SCOUT-2026-10-20.md` was reconciled into those same owners. Source-anchor repair, tested families, linked-view consistency, confirmed run saves and small builder acceptance packs extend existing capabilities; optional package/stack adoption remains deferred. The roadmap's UX1-UX5 connects these to finding/resuming work, subject-appropriate editing, review, recovery and accessible visual design. The briefs and current UI source informed this pass; there was no fresh browser/human validation or external-runtime trial.

The user then supplied a concrete planning use case: an EMT practice exam returned for review, to serve as the basis for questions and Quizlet-style study. `ROADMAP.md` IQ1-IQ5 now routes exam absorption, key/transcription review and linked question/card derivatives through existing source/assessment/artifact owners. It is the leading pilot candidate, ahead of the earlier illustrative calculus example. The user clarified that photos will be needed, questions and an answer sheet plus the total wrong are available, and the context is open note. Actual images, answer-sheet role/key availability, per-item corrections and content quality remain unverified; aggregate wrong count cannot establish individual misses. A small standalone exam-to-practice/card slice can precede the complete graph/editor or a new renderer, after necessary provenance/compatibility contracts. No exam was opened/imported, no clinical answer was authored and implementation remains on hold.

These planning passes change documentation only. The earlier dirty files, importer and fixtures remain preserved. No app code, dependencies, real learner data, running server, migration, Anki collection or provider configuration was changed; no commit or push. See the current roadmap before using an older continuation's completed audit/storage steps or commit permissions.

Scout/UI integration verification: 44 local file/anchor references passed, along with whitespace/conflict checks and `git diff --check`. A start/end hash comparison found changes only in the seven intended planning/research documents. Application tests/build, browser proofs and human UI acceptance were not run for this documentation-only update.

## Course UI and desktop planning extension, 2026-10-21

The user requested adding the useful parts of Tartan, especially course-centered UI and desktop features, considering similar promising small developer projects found through LinkedIn, and considering the visual/interactive appeal of `manraj.me`. [ROADMAP T1-T5](ROADMAP.md#course-centered-ui-desktop-features-and-visual-character) now routes course homes, contextual capture, an optional desktop/file bridge, original visual character and explanatory interactives through existing capabilities and milestones. Lumen remains the learning core; a wholesale Tartan base/storage switch is not selected. The desktop trial follows a useful browser flow and does not block the EMT pilot or Anki bridge. A packaging framework has not been chosen.

[Comparison and scouting evidence](docs/TARTAN-COMPARISON-2026-10-21.md#planning-integration-and-design-scouting) records Tartan source inspection, a bounded signed-in LinkedIn feed sample, portfolio visual/keyboard-control observations and documentation-level adjacent projects. Promotional claims are not runtime proof. This is planning only: no source implementation, dependency/provider enablement, app installation, learner-data migration, external communication, commit or push. Documentation links, scope and whitespace are checked separately from application tests/build and human acceptance.

Verification: all 40 local file/anchor references passed, with no conflict markers and a passing `git diff --check`. Before/after hashes identified changes only in the five intended documentation files. Application tests/build and Lumen browser proofs were not run for this documentation-only extension.


## Course workspace implementation, 2026-10-21

The user subsequently authorized implementing those pieces. The delivered slice adds course homes/rail, pinned and recent course navigation, source/practice/artifact/site sections, contextual note/link/file/photo capture, a keyboard command palette, original course styling and a note-backed interactive secant example. It reuses the existing learning records and validated backups without changing the learner schema. Small navigation preferences now use localStorage; content and learning history remain in IndexedDB.

An optional Electron 45 desktop shell runs the same built UI at `lumen://app/` in a separately labeled profile, with native file review, opt-in global capture and explicit complete-backup transfer. An unsigned local Apple silicon `.app` is packaged under `work/desktop-packages/`; nothing is installed globally. No live synchronization, embedded website login, OCR or voice-cloning feature is claimed. See [delivery and verification](docs/COURSE-WORKSPACE-IMPLEMENTATION-2026-10-21.md). Prior planning sections above are dated history; the current instruction at the top governs.

## EMT-Basic practice quiz planning, 2026-10-22

The user asked for Albert.io-level practice and EMT-Basic quizzes aligned to national requirements and Virginia, drawing on the AAOS textbook, local notes, the planning vault and, read-only, the old Itembank. [ROADMAP E1-E8](ROADMAP.md#emt-basic-practice-quizzes-albert-level-target) routes the work; [the plan](docs/EMT-QUIZ-PLAN-2026-10-22.md) holds the evidence and open questions. Planning only: no import of real material, no source change, no commit.
**Implemented later the same day.** The user then said to implement E1-E8. They are in the working tree, uncommitted: a dedicated quiz runner and "Practice quizzes" page, item status and blueprint tags, coverage, weighted quizzes and timed mock exam, draft-only importers under `scripts/import/emt/`, advisory lint, grounded generation as drafts, honest adaptivity and three new item formats. See [the delivery and verification note](docs/EMT-QUIZ-IMPLEMENTATION-2026-10-22.md). Schema stays `schema: 1`; new fields are additive and a backup that uses them is envelope version 3. Real EMT material has not been imported; imported output sits in git-ignored `work/emt-import/`. Browser proof used synthetic data on a preview port, not the real origin. No commit, push, provider, installation or human acceptance.

## Overnight review and hygiene pass, 2026-10-26 (resume point)

Level of work: active product, no features (ROADMAP October 25 disposition). Source edited, tests passed (215 passed, 1 skipped, 18 files), build passed, browser proof `emt-quiz-proof.mjs` 38 of 38 on a preview at 127.0.0.1:5192. Nothing committed, pushed or installed; human pilot P1 to P5 still open and is the remaining gate.

- Protect: bundle, tracked diff and untracked tar in `~/.local/share/codex-recovery/lumen-2026-10-26/`.
- The build was failing at start (TS2367, `QuestionFields.tsx`). Fixed.
- Review: [docs/E1-E8-REVIEW-2026-10-26.md](docs/E1-E8-REVIEW-2026-10-26.md), 35 findings by file. F1, F2 and F5 reproduced by test. Fixed: F1 (`setItemMeta` stale review), F9 and runner state leak between runs, Leave button name, one stale `AGENTS.md` command row.
- Tests: [docs/TEST-CONSOLIDATION-MAP-2026-10-26.md](docs/TEST-CONSOLIDATION-MAP-2026-10-26.md). There are 19 test files, not 73; one merge done.
- Ideas S6 to S8 added to ROADMAP §Feature-scout reconciliation as proposals.
- Another writer was active in this tree (category-sort test and doc, 03:10). Resume by diffing `git status` against `untracked.tgz` before editing `src/`.

Open questions for Weibao:
- **Q1** Commit the whole uncommitted tree (E1 to E8, course workspace, category-sort) on a branch, in separate commits? Not done: AGENTS says work here authorizes no commit.
- **Q2** May an imported draft file carry a source-review attestation that lets an agent-keyed item reach `reviewed` (F2)? Today it can; the note says it cannot.
- **Q3** Should the default blueprint quiz stay strict about tagged items only (F5)? Today untagged libraries cannot start it (S7).
- **Q4** Download a backup before opening 127.0.0.1:5173: `npm run build` rewrote the `dist/` that preview serves, and the earlier `dist/` was not saved.
- **Q5** Delete or port the stale v1-era proofs `browser-proof.mjs`, `assessment-proof.mjs`, `edge-proof.mjs`?

## Commit consolidation and follow-up, October 26, 2026

Weibao explicitly requested local commits for the six overnight project lanes and a follow-up plan grounded in Codex chats. This resolves the overnight Q1 commit question. Work is checkpointed on `codex/checkpoint-deliveries-2026-10-26`; source and research/planning are grouped separately. Earlier no-commit statements describe their original sessions. No push or release is authorized by this checkpoint.

The latest inspected Codex chats are `01a17650-b108-75d2-8c1e-610898aa3510` (category sorting and intake standards) and `01a1769f-904f-7851-a2d0-bd9e246fc39c` (native icon and data-preserving build switch). Both completed. Their later results explain the overnight second-writer warning; this checkpoint preserves the combined current source rather than restoring the older recovery tar.

Verify the staged source in an isolated directory with synthetic tests. Do not overwrite the currently served `dist/`, open port 5173, migrate data or rerun real imports for a commit check. New test/build results are recorded in the central commit follow-up receipt; historical browser and installed-app evidence retain their dates.

Next product gate remains P1 to P5 on a backed-up workspace. Then address the E1 to E8 review's unresolved content-review attestation and untagged-blueprint decisions in their owning documents. Category-sort keyboard/assistive-technology acceptance and independent clinical review remain separate. Future question batches should follow actual independent errors, not a volume target. Logo refinement is deferred until user feedback. No new content batch, roadmap wave or automatic chat dispatch follows from this commit.
