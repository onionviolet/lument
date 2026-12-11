# Lumen project state

Lumen turns material into practice. A learner can read a passage, try a question, check the answer against its source and return later. Quick sets work without a course, an account or AI. The [product brief](ONE-SHOT-PROMPT.md) names the original requirements. The [coverage map](docs/ROADMAP-COVERAGE-2026-12-11.md#roadmap) owns the sequence.

## Authorization

On December 11, 2026, Weibao accepted the defaults for D1 through D5: "For Lumen we can let them work by themselves". [Decision record](docs/ROADMAP-COVERAGE-2026-12-11.md#decisions-for-weibao-ranked)

| Decision | What it covers |
| --- | --- |
| D1 | Land the installed reader-practice source on `main`. Landed December 11 in `d53fac3`. |
| D2 | Build the desk behind `#desk`: course outline, open page and a drill panel. Keep the current shell until the desk covers its routes. |
| D3 | Unattended work is authorized for **Now [C] slices only**. Stay within the slice's write area and meet its end check. The supervisor reviews and merges green, in-scope changes, then pushes `main` (run rule relayed with his Dec 11 answer "For Lumen we can let them work by themselves"). Each slice gets a blind second-model check. UI slices supply matched before/after captures, navigation clicks and return position. At most five slices may await Weibao's review. |
| D4 | File-first course authoring is **Next**. X5 will test editing one Mandarin folder with an agent inside the desk. |
| D5 | Keep the coverage map in the public repo. The planning ledger and untracked dated delivery records have private archive copies outside it. |

Push, publication, paid providers, global installation and real learner-data migration require separate authorization. Keep credentials, profiles, backups and learner material out of Git. Use synthetic fixtures for checks. Importing real Itembank folders or using the old Itembank repo or provider memories for product direction requires Weibao's direction.

## Current state

| Capability | What is available | Evidence |
| --- | --- | --- |
| Installed Mac app | The Dec 8 Tauri build at `work/desktop-packages/Lumen-Tauri/Lumen.app` includes explore, drill and return. Its executable hash is `29ea9294…c48`. The matching reader-practice changes are on `main`. | [Installed binary comparison, F1](docs/ROADMAP-COVERAGE-2026-12-11.md#where-it-stands), then `d53fac3` |
| Courses and Today | Today resumes unfinished work and shows readings and due practice. A course opens its guide or overview and links readings, sets and question collections. Objectives and prerequisite links use a note-backed graph. | [Today](src/TodayPage.tsx), [course home](src/CourseHome.tsx), [graph](src/course-graph.ts) |
| Cards | Quick sets support six study modes, Learn rounds, due review and image labels. Anki text export uses stable card IDs and skips image cards. | [Study modes](src/Study.tsx), [Anki export](src/anki-export.ts) |
| Questions | The runner supports 19 formats, immediate practice feedback, deferred test feedback and resume. Review includes missed items, source return and rubric marking. The type explorer lets learners compare examples, practice a matching type and return to the example. | [Formats](src/formats.ts), [runner](src/QuizRunner.tsx), [explorer](src/QuestionTypeExplorer.tsx) |
| Reading | The source reader opens cited material. The desktop folder reader opens Markdown lessons with Mandarin glosses and pinned word cards. A starred-word drill remembers the lesson, section and scroll position. | [Folder reader](src/FolderReader.tsx), [return position](src/reader-drill.ts) |
| Study guides | Import a guide, reveal worked steps, check answers and keep attempts across revisions. Blocks can include recall tables, self-marked model answers, translation checks and code-output or trace questions. Collected items and exam windows restrict access. | [Guide reader and checks](src/StudyGuides.tsx), [backup version tests](src/backup-versions.test.ts) |
| Exam Rehearsal | A custom exam profile records known parts and timing. Rehearsals draw eligible reviewed questions, defer feedback and report results by part. Linked misses return to the relevant guide item. | [Rehearsal](src/RehearsalPanel.tsx), [miss map](src/miss-map.ts) |
| File intake | Preview a study sheet or Markdown lesson, save it alone or in a course, then reopen the accepted revision. Receipts and accepted files travel in backups. | [Study files](src/study-files.ts), [file proposal contract](docs/BACKGROUND-MCP.md#proposing-a-study-file) |
| Desktop MCP | A matching server and app can queue set edits, question drafts and guarded corrections. A separate import accepts collections with matching agent source-review records. Job receipts identify what was saved. | [Bridge, review rules and native checks](docs/BACKGROUND-MCP.md) |
| Storage and recovery | Browser and desktop keep separate profiles. A validated backup transfers records and media. Desktop can save a new backup in a chosen folder at most once a day while open. | [Backup](src/backup.ts), [automatic backup](src/AutoBackup.tsx) |

## Checks and open work

Run `npm test`. For a production build use `npm run build`. For the browser flows use `npm run proof`, which includes the build and runs on synthetic data. Keep the learner browser origin at `http://127.0.0.1:5173/`. Use a separate profile for native proofs and keep the proof feature out of learner packages. [Verification guide](docs/AGENT_VERIFICATION.md)

The coverage map's F2 records 1,296 tests passed, 9 skipped, 58/58 EMT browser checks and zero axe violations on `a266338`, before the reader-practice source landed. The Mac Pinyin Return check, a screen-reader pass, learner usability feedback and independent clinical review of EMT content remain open. [Dated evidence](docs/ROADMAP-COVERAGE-2026-12-11.md#where-it-stands)

The full course graph, general artifact workbench, Anki import and scheduling bridge, and voice teach-back remain open. The exam-window default for take-homes, review authority for imported draft keys and the default quiz's blueprint-tag requirement remain owner questions. The [roadmap](ROADMAP.md) keeps the product constraints and proposals.
