# Lumen product direction

<a id="sequence-and-acceptance-gates"></a>The [user vision](USER-VISION.md) and December 13 sequence below guide new work. The [December 11 coverage map](docs/ROADMAP-COVERAGE-2026-12-11.md#roadmap) retains the Desk decisions and earlier evidence. [Project state](PROJECT.md) records what has landed and what the supervisor may merge.


## December 13 · recovered direction

Weibao approved R1 and a joint R2/R3 start after the December 12 origins audit. Keep the direct study path and existing navigation. The first two demonstrations below are implementation choices. The previous draft P7–P10 sequence is superseded.

| Stage | Learner outcome | Next evidence |
| --- | --- | --- |
| R1 · Recover | Preserve the full-roadmap, recognition and Mandarin Desk work before reusing it. | Verified private source snapshots on December 13. Compare features individually on the current app. The archived work is not integrated as a whole. |
| R2 · Everyday study, active | Skim and repeat, choose a multiple-choice problem from the lesson, understand a wrong option and return to the same example. | Pair with R3. Check a source detour, an interrupted response, an edit and backup restore. Then compare the recovered X3 method drill, matching and mixed practice. |
| R3 · Interactive teaching, active | Change a condition and see the reasoning change. | Start with Mandarin timing and probability with and without replacement. Compare with static worked pairs and ask for an unseen choice later before claiming learning benefit. |
| R4 · Course intelligence, future | Find the original, reuse suitable existing questions and expose gaps before drafting more. | Try an objective with both adequate coverage and a missing distinction. Revisit X5 if manual file selection gets in the way. |
| R5 · Long-term learning, future | Return to a prior confusion with a different case and keep portable history. | Distinguish fresh items from repeats and assisted checks. Evaluate the recovered scheduling and Anki work before choosing an integration. |

X2 question types landed in 76a4705. X1 and X3 have separate candidates. X4 first use, X5 linked folders, X6 human review and X7 navigation changes retain their separate scope. The existing Desk, reader, guide, exam and quick-set routes stay available. A new release, installation or migration requires a separate decision.

## December 14 · UI rethink trial (proposal)

Weibao asked on December 14 to rework the UI from the ground up and trim the excess. Branch `claude/lumen-ui-rethink-1214` adds a study shelf behind a reversible switch: `?shell=study`, or Settings, Layout. The classic sidebar stays the default. Comparison, frames, checks and decisions D1 to D5 are in [UI rethink](docs/UI-RETHINK-2026-12-14.md). None of it is adopted.

## Product outcome

Bring material, reuse existing work, connect it to objectives, choose a useful explanation or representation, practice, receive feedback, return later and export everything. A quick set or standalone artifact must remain useful without creating a course, configuring an agent or enabling AI.

Weibao described the study loop on December 7: "I want to explore the variations first, drill when I feel ready, then come back to the same spot." On December 11 he accepted the desk direction for that loop: keep a course outline beside the open page and run the drill in a panel. The current reader and question-type explorer already support leaving for practice and returning. The accepted design keeps the learner on the page during a drill. The existing shell remains available until the desk covers its routes. [Decision and comparison](docs/ROADMAP-COVERAGE-2026-12-11.md#where-it-stands)

## Interactive study guides and Exam Rehearsal

Weibao asked on December 4 for interactive guides grounded in an instructor's review and a separate exam practice mode. A guide explains an item and records attempts. A rehearsal follows the known exam format, holds feedback until submission and links a miss back to its guide. The implementation covers part of the [guide and rehearsal requirements](docs/STUDY-GUIDES-AND-EXAM-REHEARSAL.md).

The October 21 teaching requirements apply to explanations and rationales. Start with the question, explain how to choose the method, work through each consequential step and show where cases split. [Teaching guidance](docs/TEACHING-GUIDANCE.md)

## Returned exams and question absorption

The October 22 goal was Albert-style EMT practice aligned with national and Virginia requirements. A returned practice exam is one proposed source. Preserve page order, question wording and the distinction between a learner's answer, a proposed answer and a documented key. An aggregate score cannot identify individual misses. The exam's reuse policy, key provenance and applicable Virginia protocol remain open. [Assessment intake standards](docs/ASSESSMENT-INTAKE-STANDARDS.md)

## Retained scope and constraints

| Area | Constraint |
| --- | --- |
| Courses and evidence | Connect units, objectives, prerequisites and reusable explanations. Keep source revisions, attempts, assistance and self-marks identifiable. Reviewing a card or revealing an answer does not establish mastery of an objective. |
| Sources and practice | Preserve originals, citations and a path back to the passage. Keep source changes visible. Check subject work in its own terms, including code traces, units, derivations, diagrams and written arguments. |
| Ownership and recovery | Preserve stable IDs, earlier revisions, history and portable backups. Validate imports and reject unsupported versions visibly. Keep learner responses separate from reusable content. |
| Optional tools | Keep provider use explicit. Validate generated material and stale revisions before acceptance. Keep credentials and raw agent state out of learner backups. |
| Quality | Check keyboard, phone, offline recovery and large-library behavior on the relevant route. Human accessibility, audible speech, clinical accuracy and usefulness to a learner need their own evidence. |

## UI flows and product quality

**Earlier design proposals** (October and November 2026, summarized December 11). The original plans considered a reusable artifact workbench, alternative representations, selection-based help, reviewed outputs, tested exercise families and computation with visible inputs and stale results. Other proposals cover Anki observations and scheduling, optional voice and teach-back, resumable builder jobs, source repair, external folders and Obsidian links. The proposals also include replaying a miss with its corrected key, matching the ready count to the blueprint draw, and keeping keyboard focus while reordering answers. The [schema design](docs/SCHEMA-V2-DESIGN.md) describes the proposed relationships. These proposals have no separate implementation order.

## Course-centered UI, desktop features and visual character

The October 21 course-workspace direction called for course navigation, contextual capture, a desktop file bridge, course typography and accents, and demonstrations with linked controls. Remaining proposals include direct manipulation with keyboard and text alternatives, source and artifact views side by side, recovery for interrupted work, and optional calendar or grade context. Graph labs (including spanning trees, matching and coloring) and narrated interactive scenes remain proposed examples. The full earlier proposals, including pilot checks and tool candidates, are preserved in Git at `git show ca5809f:ROADMAP.md`.

## P6 local file study, December 12

Weibao chose the interactive studio, agent-prepared course material and original reading within reach. Earlier use was mostly rote familiarization and memorization. The December 12 instruction to implement and keep working authorizes the local P6 slice below. The December 11 Desk and reader decisions still guide those routes. This section records the file-study sequence.

| Horizon | Learner outcome | Check or dependency |
| --- | --- | --- |
| Now · P6.1 | Open Today and start file study immediately. Skim the Mandarin examples, repeat two marked words, try an optional meaning check, and return from the cited passage. | Compare the same terms with Desk and the existing lesson reader's return. Keep existing links and app navigation. |
| Now · P6.2 | Play the synthetic tag example, switch one bag's tag to see its destination change, then sort a separate case with the key hidden. | Close halfway through, edit the source and course files, reopen offline, finish the original exercise, and use the new revision for a fresh drill. |
| Now · P6.3 | Open editable JSON and Markdown from a local agent, review validation and revision changes, and keep a bad import from altering the saved course. | Stable IDs, local snapshots, progress and a backup round trip with existing workspace material. |
| Next · proposal | Review changes from a linked folder with a source-level diff and see why a changed key needs review. Connect selected material to an existing Lumen course or Desk. | Use real course materials only with separate authorization. First check if manual intake and the Today route are discoverable. |
| Later · proposal | Try a manipulable visual model for material that needs spatial or causal reasoning, linked to an independent rehearsal. | Choose a real teaching case, measure transfer, and retain accessible alternatives. Decide portability for linked PDFs, audio and annotations before generalizing authored interactions. |

Source evidence is the December 12 ideaboard and pilot, the December 11 coverage map, the existing reader's saved section/scroll behavior and the current Category sort practice. Desk works well when the written context is the main surface. The file-study surface gives primary space to the one cue or variable under study and opens the original by stable anchor. A dialogue-turn surface is a later option where waiting for and producing a turn is the learning task.

The P6 closeout checks use the existing reader, the matched Desk guide and Lumen's category-sort control as sibling routes.

| Experience | Earliest cause found | Regression check |
| --- | --- | --- |
| Fresh entry and return | The pilot skipped the app shell. During integration, a second page whitelist accepted the route in hashes but rejected it on a clean launch. | Start from Today, return there during an unfinished sort, then revisit the root URL offline after leaving from the active study route. Keep the existing source and set routes passing. |
| Rehearse, interrupt, edit | Desk's spot restores the reading position. Its transient drill UI does not carry a partial response across a close. The baseline save banner could briefly describe the preceding save while an accepted edit waited to flush. File course acceptance queues an immediate transaction and marks the workspace dirty immediately. The file studio stores placements and the immutable question/source revision with the session. | Change one worked tag, place one independent token, accept a new key offline, reopen the old exercise and finish it. Visit a sibling lesson and return with a typed answer intact. |
| Open a citation or replace a file | A filename alone cannot prove the quoted section persists. Earlier recall results can be misleading when the cited section changes. | Validate real Markdown headings outside code fences and digest the source sections. Reject malformed imports, keep old snapshots and retain a sibling's unchanged meaning result. Verify private backup restore and overlapping-course refusal. |
| Use sorting by touch or with voice and keyboard controls | The shared sort control skipped a heading level in this view and its accessible placement names omitted the visible button phrase. | Align the bucket label and button names in the shared component. Run the phone sort and the existing question route against the same component. |

### P6 local delivery check

| Route | Before and cause | Local result and proof |
| --- | --- | --- |
| Today to file study | Today showed a generic resume button. The persisted lesson and response count were available in the course record but absent from the card. | Today names the saved lesson and position. At 390 × 844, **Resume file study** and the next category picker are fully visible from the initial viewport. Matched captures are under `work/rehearsal/delivery/` and `work/rehearsal/p6/`. |
| Sort, source and return | A narrow resumed sort placed its first move below repeated tutorial text and an inactive Return button. The source reader also used a document-wide scroll action to find its anchor. | The file-study layout puts a destination picker on each token and moves help below the board. Placing a token from the picker focuses the next unplaced picker. The source scroll stays inside its dialog. Phone proof checks focus, saved placement and return scroll within two pixels. The regular quiz sort's desktop and phone paths also passed. |
| Native resume after edit | Browser proof previously covered the transition. Native delivery needed an isolated launch and restart using the actual production frontend. | A staged macOS proof executable passed 17 checks in a hidden WKWebView with a fresh synthetic data store. It accepted a changed JSON and Markdown pair, cold-reopened the partial sort on its earlier revision, checked it against that revision, and opened the new case separately. The proof exercises the file input handler with synthetic File objects. The system file picker and human interaction are outside that receipt. The installed executable checksum and frontmost app matched before and after the run. |

Browser walk after a production build runs with `node scripts/verify/rehearsal-studio-proof.mjs`. To stage the native proof, build with `npx tauri build --features proof --no-bundle --config src-tauri/tauri.proof.conf.json` and run `node scripts/verify/tauri-file-study-proof.mjs`. Pass an executable path if using a separate Cargo target. The native test refuses a binary without the proof identity and background mode. Run logs and install checksum confirmation are under `work/rehearsal/delivery/`.

### December 13, 2026 · Claude handoff

Originating Codex thread `01a26c0c-848a-7e12-a9a8-85832f625a83`, coordination thread `01a2719e-1507-7e92-a43f-1d11361d68db`. [Weibao’s goal](USER-VISION.md) is “I want to explore the variations first, drill when I feel ready, then come back to the same spot.” R1 preserved three candidates. R2/R3 pair Mandarin timing and recovered ticket simulation with multiple choice. See [origins and transcript references](docs/LUMEN-ORIGINS-AND-DIRECTION-2026-12-12.md) and [delivery record](PROJECT.md).

Use the Codex worktree `9fad/lumen`, branch `codex/lumen-r2-r3`, HEAD `65aca98` at handoff, fetched main `03d5cdd`. The 18 R2/R3 paths were local and unstaged at handoff. They are committed in `bd7d0f8` and still unpushed. Modified here are PROJECT.md, ROADMAP.md, scripts/verify/rehearsal-studio-proof.mjs, src/rehearsal/{FileStudyPage.tsx, RehearsalStudio.tsx, course-file.ts, course-file.test.ts, rehearsal.css} and studio/examples/rehearsal/{README.md, study-lab.course.json, train-station.md}. New are USER-VISION.md, src/rehearsal/{ChoiceStudy.tsx, OriginalSource.tsx, choice.css, draw.ts, draw.test.ts} and studio/examples/rehearsal/tickets.md.

Preserve the overlapping follow-up edits and ignored `work/rehearsal/p6/dec13-corrections.patch`. Reverse dry-check passed, so its changes are already present. Do not reapply. They retain checked vocabulary feedback on the old passage, carry help across revision adoption and prevent button contrast loss. The later `work/rehearsal/p6/contrast2.log` records eight browser passes. Earlier `work/r23/` totals predate those edits. No preview or proof listener on 5266–5268 or 5192 at handoff. No implementation process left running by this thread. Installed R2/R3, picker use and learner benefit remain unverified. P6 staged native proof covers only the earlier route.

**Proposed audit, not a new decision.** Check transcripts and implementation quality even where tests pass. Compare Itembank’s distractor reasoning and the original interactive ambition with this observable test. Get help, edit the source, reopen offline and verify the original attempt stays assisted. Then change the deciding fact in an unseen problem, hide the worked answer and check whether the learner can choose independently and return to the same spot. Browser automation can verify labels and recovery. Installed delivery needs a separate check, and transfer needs an actual learner.

### Claude coordinator, 2026-12-13

Cause: ChoiceStudy counted prior attempts per revision (`prior`/`fresh`/`next`), so a repeat of a question already explained was labeled "Answered without help." after an edit or on the second pass. Attempts persist across adopt-latest (FileStudyPage `Use latest revision` copies `saved.attempts`), but the label and the fresh-question pick ignored them.

Change: `recallOf` in `src/rehearsal/course-file.ts` keys attempts by question ID across revisions (a session is one lesson). `src/rehearsal/ChoiceStudy.tsx` picks a fresh question across all revisions and labels a repeat "Seen before[, after help]. Not counted as independent." The stored attempt shape and scoring are unchanged.

Changed files: `src/rehearsal/course-file.ts`, `src/rehearsal/ChoiceStudy.tsx`, `src/rehearsal/course-file.test.ts` (new adopt-latest repeat test), `scripts/verify/rehearsal-studio-proof.mjs` (new repeat step; first-attempt "Answered without help" lines stay valid). Evidence: Vitest 1318 passed, 11 skipped; `npm run build` passed; `rehearsal-studio-proof.mjs` all journeys PASS headless. Not committed.

Remains: transfer probe content with more questions and 3+ options, native proof extension, installed delivery (all need Weibao's yes or later work).

### A6 transfer check, 2026-12-13 (browser only)

**Prior failure.** The earlier repeat fix keyed prior attempts by question ID. Renaming an answered question gave it a new ID, so the picker offered it as a new case and a correct answer read "Answered without help." A relabeled copy counted as fresh evidence. The sample had two questions per lesson with two options, and the key was always second, so nothing unseen remained after help, an edit and a return.

**Observed improvement.** `choicePrint` in `src/rehearsal/course-file.ts` identifies a question by its text (prompt, option set and key, ignoring IDs, option order, case and punctuation). An earlier check counts as the same question when the ID or the printed text matches. The picker uses the same rule, and an import that repeats one question under a new ID within a revision is rejected. Option order is now a seeded shuffle derived from lesson, question and times seen, so a reload shows the same order. The synthetic sample has seven timing cases and six ticket cases with three or more options each, where several stems leave the early, late or kept, returned conclusion for the learner to infer. Headless Chrome, offline after load, on the production build: explore the worked pair, ask for help on the first case, import an edit that renames that case and adds one with a changed deciding fact, reload offline, keep the old revision pinned, adopt the new one, answer an unseen case ("Answered without help."), read the rationale for a wrong choice on the changed-fact case, then reach the renamed copy and see "Seen before, after help. Not counted as independent." Disabling the text match made the same journey fail at the picker, so the check can catch the defect. Captures: `work/rehearsal/p6/20` to `25`. Run log: `work/a6/proof5.log`. Coordinator review fixes on the same day: the chosen radio is drawn filled in review, the footer adds "N earlier on other revisions (M assisted)" so counts match the seen-before label, and a second edit step shows a changed key under the same ID offered as a new case and a capitalized stem staying seen. A second negative control (same ID always seen) failed at the picker, `work/a6/proof-negative-control-2.log`.

**Remaining weakness.** The match is exact on purpose. A paraphrase, or a case with the same deciding fact and different numbers, counts as new. Only a person can judge whether the second case measures transfer, and the sample's changed-fact case was written by the same lane that wrote the check. Under one ID, a changed key or option set now counts as a new question and a cosmetic or reworded-stem edit stays seen. A stem-only change to the deciding fact with identical options and key still counts as seen, which under-claims. The page now says "Edited since you answered. It counts as seen because its options and key are unchanged." so the learner or author can see why, and nothing is guessed. That is labeling only. Treating such an edit as new would be a product choice and stays a proposal. Backup restore of labels is a unit test, not a browser step. No learner has used this. Nothing was installed.

**Next check.** Have Weibao or a learner with no authoring context work the Draw lesson once with the worked example hidden after the first case and record which unseen cases they get right on the first try. Then rerun `node scripts/verify/tauri-file-study-proof.mjs` against a rebuilt proof binary with a choice step added.

**Proposals, not decisions.** Six or more questions with three or more options, shuffled order and stems that omit the deciding fact are design suggestions applied to the synthetic sample only. The schema still accepts two questions and two options.

**Staged native result (2026-12-13).** A proof-feature build in this worktree's own `src-tauri/target` (a copy of the dependency cache from the main checkout, then `npx tauri build --features proof --no-bundle --config src-tauri/tauri.proof.conf.json`, 59 s) ran `node scripts/verify/tauri-file-study-proof.mjs` in the hidden background WKWebView with a fresh synthetic store, exit 0, log `work/a6/native-proof.log`. After the earlier sort route it now covers: the worked pair, help on the first case, an edit that renames the answered case and is saved, a cold quit and reopen, adopting the latest revision, an unseen case labeled "Answered without help.", and the renamed copy labeled "Seen before, after help. Not counted as independent." Limits: bundled assets mean there is no network to cut, so "offline" is inherent and not simulated; synthetic File objects stand in for the system file picker; no human interaction; the stem-edit label is covered only in the browser proof. Not installed to /Applications and no computer-use access was used. The browser proof (`work/a6/proof6.log`) includes the new label step, capture `26-reworded-stem-flagged-edited.png`.

### Phone reach and timing lab label, 2026-12-13

- **User goal.** "Explore the variations first, drill when I feel ready, then come back to the same spot" on an ordinary route, including a phone.
- **What prior work got wrong, and why.** The timing lab's conclusions were correct at every expected hour with arrival fixed at 8:00 (checked in the browser). The cost was in reaching the next action. At 390 by 844, "Try multiple choice" sat at y=844 and "Check answer" at y=880 once a three-option case opened, so every case needed a scroll. The earlier checks were assertions on text and focus, which pass even when the button is off screen. Part of the cause was the global `label` rule in `src/style.css`, which stacks children, so each radio sat above its option text and added about 30 px per option. At 8:00 the selected button said "Actual" and never "Expected".
- **Reference examined.** The running production build driven at 1280 and 390 wide (`work/a6/walk/clicks.mjs`, `phone.mjs`), plus the P6 rule in this file that the first usable move must appear before scroll.
- **Alternative considered.** Auto-scrolling the card into view when a drill opens. Rejected: it moves the page under the learner and does not help the "Return to example" step. Removing steps was also considered. The desktop path is six clicks from Today (Start file study, lesson tab, Try multiple choice, pick, Check answer, Return to example) and each earns its place, so none was removed.
- **Observable improvement.** Radios sit beside their text (negative control with the stacking restored: text x was 63, needed over 90). The controls row is sticky at 700 px and narrower (negative control with it static: "Try multiple choice" ratio in viewport 0.05). New `phoneReachJourney` in `scripts/verify/rehearsal-studio-proof.mjs` asserts all three actions are fully on screen at scroll 0, and that 8:00 reads "Actual · Expected". Capture `work/rehearsal/p6/27-phone-actions-within-reach.png`. Proof logs `work/a6/proof9.log`, controls `work/a6/proof-negative-control-3.log` and `-4.log`.
- **What remains unsatisfactory.** Start file study opens the vocabulary lesson, so the timing lesson costs one extra tab tap. Whether the sticky bar hides a line of feedback on a short phone is unchecked on a real device. Nothing here was run on the installed app, and the staged native build was not rerun for this CSS change. Browser emulation of 390 wide is not a real phone. No learner has used it.

### Resume card names the explored variation, 2026-12-13

- **User goal.** Come back to the same spot after exploring variations.
- **What prior work got wrong.** The spot itself was restored correctly (worked example, expected hour, put-back setting and pair number survived a detour to Library, browser Back and a reload; `work/a6/walk/spot.mjs`). The Today card only said "Worked example", so the learner could not tell which variation would return.
- **Reference examined.** The running build and `src/TodayPage.tsx`, which already renders the place text from `fileStudyResume`.
- **Alternative considered.** Adding a second line or a preview of the lab. Rejected as more to read for the same information.
- **Observable improvement.** The card reads "Worked example · expecting 9:00" or "Worked example · ticket put back" or "first ticket kept out". Unit test in `course-file.test.ts`; browser step in `transferJourney`; negative control with the branch disabled received only "Worked example" (`work/a6/proof-negative-control-5.log`). Proof `work/a6/proof11.log`.
- **What remains unsatisfactory.** The card does not name a drill in progress beyond "Choice saved". Browser only; the staged native proof and installed app were not rerun for this change. No learner has used it.

### Installed candidate, 2026-12-13: skipped, app in use

Weibao authorized a reversible install. The authorization says not to quit Lumen if it is running, and to record and skip. It is running: pid 74761 (up about 5.7 days), `<main checkout>/work/desktop-packages/Lumen-Tauri/Lumen.app`, version 0.1.1, executable SHA-256 starting `29ea929435f8…`, data under `~/Library/Application Support/local.lumen.learning.tauri`. Nothing was backed up, packaged into that location, installed, launched or quit. The installed app therefore remains unverified for R2/R3. No learner or installed-app result exists.

**When Lumen is closed, the exact steps** (rollback first so it exists before any change): `D=.local/install-$(date +%Y%m%d-%H%M)`; `mkdir -p $D`; `cp -R <installed Lumen.app> $D/Lumen.app.bak`; `cp -R "$HOME/Library/Application Support/local.lumen.learning.tauri" $D/data.bak`; `npm run desktop:package`; replace the app bundle with `src-tauri/target/release/bundle/macos/Lumen.app`; launch; check version and hash; run the Draw lesson journey; quit; relaunch; check persistence. Rollback: quit Lumen, `rm -rf <installed Lumen.app>`, `cp -R $D/Lumen.app.bak <installed Lumen.app>`, and if the data changed, `rm -rf` the data folder and `cp -R $D/data.bak` back to its path.

### Resume card describes a drill in progress; start and resume landing, 2026-12-13

- **User goal.** Return to the same spot, with an honest sense of how far the drill got.
- **What prior work got wrong.** For a drill the card said only "Choice saved" or "Multiple choice", whatever had happened before. On the first request ("Start file study should land on the lesson the learner was last working in") the code was already right: the Start label appears only when no course record exists, so vocabulary is the first-run landing. Once a record exists the button reads "Resume file study" and opens `record.selected`, which every session change updates. Browser evidence: `work/a6/walk/spot.mjs` (Tickets lesson restored after Library, Back and reload) and `transferJourney`, which resumes into the Draw lesson from Today.
- **Reference examined.** `src/TodayPage.tsx` and `fileStudyResume` in `src/rehearsal/course-file.ts`.
- **Alternative considered.** "Case n of m" by position. Rejected because the offered order skips seen cases and repeats, so position misleads. The card counts distinct cases checked instead.
- **Observable improvement.** "Answer feedback · 1 of 6 cases checked · last answer correct" and "Choice saved · 2 of 6 cases checked · last answer missed". The result is read from the revision the answer was checked on. Unit test, browser step in `transferJourney`, negative control with the suffix disabled received only "Answer feedback" (`work/a6/proof-negative-control-6.log`). Browser proof `work/a6/proof12.log` 10 of 10.
- **Staged native, on this head.** Rebuilt proof binary, hidden WKWebView, fresh synthetic store, exit 0, `work/a6/native-proof2.log` (30 PASS lines). It does not check the new card text. Not installed.
- **What remains unsatisfactory.** A first-run learner still lands on vocabulary, not the lesson Today would recommend, since Today recommends nothing among file lessons. No installed-app result (Lumen was still running). No learner has used it.

### Backup restore in the browser, 2026-12-13

- **User goal.** R2: understand a wrong option and return to the same example, surviving a source detour, an interrupted response, an edit and a backup restore.
- **What prior work got wrong.** Restore was covered only by a unit test on the data model. It cannot show that the Settings page, the file picker and the study page rebuild the same screen.
- **Reference examined.** The existing complete-backup restore in `scripts/verify/study-guide-proof.mjs`.
- **Alternative considered.** Restoring into a profile that already holds the course. Rejected for now: the empty-profile case is the real device-loss route and the merge rules are a separate decision.
- **Observable improvement.** `transferJourney` now downloads a complete backup after the second edit, restores it into an empty profile, and requires the Today card ("cases checked"), the "Seen before" and "Edited since you answered" labels, and the whole answer-review frame to match the original text exactly. Capture `work/rehearsal/p6/28-restored-from-backup.png`; proof `work/a6/proof14.log` 10 of 10. Negative control with the export dropping `fileCourses` failed at the Today card (`work/a6/proof-negative-control-7.log`).
- **What remains unsatisfactory.** Only the empty-profile restore is checked, in headless Chrome. The staged native app and installed app have no restore step. No learner has used it.
