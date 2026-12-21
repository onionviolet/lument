# Lumen project state

Lumen turns material into practice. A learner can read a passage, try a question, check the answer against its source and return later. Quick sets work without a course, an account or AI. The [product brief](ONE-SHOT-PROMPT.md) names the original requirements. The [user vision](USER-VISION.md) and [roadmap](ROADMAP.md) own the current direction and sequence.

## Authorization

On December 11, 2026, Weibao accepted the defaults for D1 through D5: "For Lumen we can let them work by themselves". [Decision record](docs/ROADMAP-COVERAGE-2026-12-11.md#decisions-for-weibao-ranked)

| Decision | What it covers |
| --- | --- |
| D1 | Land the installed reader-practice source on `main`. Landed December 11 in `d53fac3`. |
| D2 | Build the desk behind `#desk`: course outline, open page and a drill panel. Keep the current shell until the desk covers its routes. |
| D3 | Unattended work is authorized for **Now [C] slices only**. Stay within the slice's write area and meet its end check. The supervisor reviews and merges green, in-scope changes, then pushes `main` (run rule relayed with his Dec 11 answer "For Lumen we can let them work by themselves"). Each slice gets a blind second-model check. UI slices supply matched before/after captures, navigation clicks and return position. At most five slices may await Weibao's review. |
| D4 | The December 11 plan put file-first authoring in **Next**. The December 12 P6 request authorizes the local file-study route below. X5 still covers linked-folder review inside Desk. |
| D5 | Keep the coverage map in the public repo. The planning ledger and untracked dated delivery records have private archive copies outside it. |

Push, publication, paid providers, global installation and real learner-data migration require separate authorization. Keep credentials, profiles, backups and learner material out of Git. Use synthetic fixtures for checks. Importing real Itembank folders or using the old Itembank repo or provider memories for product direction requires Weibao's direction.

On December 13 Weibao approved R1 recovery and the combined R2/R3 start in [the roadmap](ROADMAP.md). Private snapshots of the full-roadmap, recognition-drill and X1 Mandarin candidate sources were verified against 2,593 files. Prior worktrees remain intact. This is separate from the earlier unattended lane rules.

## Current state

| Capability | What is available | Evidence |
| --- | --- | --- |
| Current source | As of December 21, 2026: branch `claude/lumen-ui-rethink-1214`, local only. It contains `origin/main` and a copy of the one commit local `main` has beyond it. | [Roadmap, Now](ROADMAP.md#now) |
| Installed Mac app | Installed December 21, 2026 from this branch at `b3bf294`, executable `295e3eb3a0b3…`. Includes the file-study fixes, one-note lessons and the course desk button. Practice notes and multi-note updates came after it. [What's new](WHATS-NEW.md) | The new app launched and wrote to its profile; its screens and saved data were not inspected. The previous app and a closed copy of the profile are kept under ignored `work/desktop-update-2026-12-21/`. |
| Courses and Today | Today resumes unfinished work and shows readings and due practice. A course opens its guide or overview and links readings, sets and question collections. Objectives and prerequisite links use a note-backed graph. | [Today](src/TodayPage.tsx), [course home](src/CourseHome.tsx), [graph](src/course-graph.ts) |
| Cards | Quick sets support six study modes, Learn rounds, due review and image labels. Anki text export uses stable card IDs and skips image cards. | [Study modes](src/Study.tsx), [Anki export](src/anki-export.ts) |
| Questions | The runner supports 19 formats, immediate practice feedback, deferred test feedback and resume. Review includes missed items, source return and rubric marking. The type explorer lets learners compare examples, practice a matching type and return to the example. | [Formats](src/formats.ts), [runner](src/QuizRunner.tsx), [explorer](src/QuestionTypeExplorer.tsx) |
| Reading | The source reader opens cited material. The desktop folder reader opens Markdown lessons with Mandarin glosses and pinned word cards. A starred-word drill remembers the lesson, section and scroll position. | [Folder reader](src/FolderReader.tsx), [return position](src/reader-drill.ts) |
| Study guides | Import a guide, reveal worked steps, check answers and keep attempts across revisions. Blocks can include recall tables, self-marked model answers, translation checks and code-output or trace questions. Collected items and exam windows restrict access. | [Guide reader and checks](src/StudyGuides.tsx), [backup version tests](src/backup-versions.test.ts) |
| Exam Rehearsal | A custom exam profile records known parts and timing. Rehearsals draw eligible reviewed questions, defer feedback and report results by part. Linked misses return to the relevant guide item. | [Rehearsal](src/RehearsalPanel.tsx), [miss map](src/miss-map.ts) |
| File intake | Preview a study sheet or Markdown lesson, save it alone or in a course, then reopen the accepted revision. Receipts and accepted files travel in backups. | [Study files](src/study-files.ts), [file proposal contract](docs/BACKGROUND-MCP.md#proposing-a-study-file) |
| Desktop MCP | A matching server and app can queue set edits, question drafts and guarded corrections. A separate import accepts collections with matching agent source-review records. Job receipts identify what was saved. | [Bridge, review rules and native checks](docs/BACKGROUND-MCP.md) |
| Storage and recovery | Browser and desktop keep separate profiles. A validated backup transfers records and media. Desktop can save a new backup in a chosen folder at most once a day while open. | [Backup](src/backup.ts), [automatic backup](src/AutoBackup.tsx) |

## File-based rehearsal

**December 21 (branch only, not installed).** One Markdown note with marked words now opens as a file course without hand-written JSON ([format](studio/examples/rehearsal/README.md#open-one-lesson-note)), at Weibao's request. Missed cases return first after a full pass and recall misses join the repeat queue. An accepted file correction applies once no question is open. "Next case" is the main button after an answer. Keyboard answering, a visible source-panel close button and clearer right and wrong picks were added. `npm test` passed with 11 skipped on the last commit of the day. The native file-study proof still expects the old "Use latest revision" step and needs updating.

The [P6 roadmap](ROADMAP.md#p6-local-file-study-december-12) owns the local integration of the December 12 pilot. The trial uses editable course and source files, immediate skim and small repeat queues, optional independent checks, and original-source detours. Desk and the established reading routes retain their existing responsibilities.

Resume from **Today → Start file study** or **Resume file study**. The local R2/R3 build adds **Compare 才 and 就** and **Draw two tickets** alongside station vocabulary and the dispatch sort. Existing saved samples can review the additions. The file lessons use the shared single-choice grader with revision-pinned file history. The probability lesson reuses the recovered candidate’s paired simulation. The other recovered features remain separate. The [authoring guide](studio/examples/rehearsal/README.md) explains the editable formats. Run the desktop edit and transfer checks with `node scripts/verify/rehearsal-studio-proof.mjs --desktop-transfer` after building. Receipts are under `work/desktop-lesson/transfer/`. Earlier mixed-device results remain under `work/rehearsal/p6/`. Rehearsal records use the existing workspace database and travel in v12 backups. Proof covers the local browser build and the staged macOS route in a hidden WKWebView with synthetic data. The [delivery record](ROADMAP.md#p6-local-delivery-check) links the reproducible checks. System file-picker interaction, human acceptance and linked-folder intake remain open.

**December 14 · Method recognition.** In **Open course files**, select [ticket-method.course.json](studio/examples/rehearsal/ticket-method.course.json) alongside [tickets.md](studio/examples/rehearsal/tickets.md). This separate example checks the rule and calculation in different questions. The [desktop roadmap](ROADMAP.md#december-14--desktop-r2r3-follow-through) records the restore result and next check.

## Checks and open work

**Speed, December 21** (headless Chrome on a production build, synthetic 153-question bank; second figure with the processor slowed four times): launch 0.2 and 0.5 s, opening the Questions tab 0.4 and 0.5 s, first question 0.05 and 0.2 s, opening a 350 KB source 0.2 and 1.2 s. The native app was not timed.

Run `npm test`. For a production build use `npm run build`. For the browser flows use `npm run proof`, which includes the build and runs on synthetic data. Keep the learner browser origin at `http://127.0.0.1:5173/`. Use a separate profile for native proofs and keep the proof feature out of learner packages. [Verification guide](docs/AGENT_VERIFICATION.md)

The coverage map's F2 records 1,296 tests passed, 9 skipped, 58/58 EMT browser checks and zero axe violations on `a266338`, before the reader-practice source landed. The Mac Pinyin Return check, a screen-reader pass, learner usability feedback and independent clinical review of EMT content remain open. [Dated evidence](docs/ROADMAP-COVERAGE-2026-12-11.md#where-it-stands)

The full course graph, general artifact workbench, Anki import and scheduling bridge, and voice teach-back remain open. The exam-window default for take-homes, review authority for imported draft keys and the default quiz's blueprint-tag requirement remain owner questions. The [roadmap](ROADMAP.md) keeps the product constraints and proposals.

## December 13 · first combined R2/R3 check

Historical: local branch `codex/lumen-r2-r3` from `65aca98`. The first file-study examples pair expected-time changes and ticket replacement with two authored cases each. A wrong answer can reopen the example under the condition where that choice fits. The second check can use a different case. The activity labels repeats after both cases. The trial keeps private attempts in the file course rather than duplicating them in global quiz history.

The December 13 local build and 1,317 unit tests passed, with 11 skipped. The standard browser run passed 58 checks and reported zero Axe violations. A subsequent mobile header and selected-hour adjustment passed the build and the dedicated desktop and phone walkthrough, including focused Axe checks, offline interrupted choice, edited key, older sample upgrade, repeat queue, original sort and source return. The full standard run predates the layout adjustment. Reproduce the dedicated walk after building with `node scripts/verify/rehearsal-studio-proof.mjs`. The new lessons have browser evidence only. Native delivery, actual picker use, human review and delayed learning benefit remain open.

R1 recovery is a private source snapshot for each of the three candidates, including untracked source and a SHA-256 manifest. The local archive is in the dated Lumen planning archive under `2026-12-13-recovery`. It excludes disposable builds, installed dependencies and learner profiles. Only the paired draw math has been brought into this slice. X1 Mandarin Desk, X3 method recognition and the broader candidate still need separate evaluation.
