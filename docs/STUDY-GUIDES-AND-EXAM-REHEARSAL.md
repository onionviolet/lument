# Interactive study guides and Exam Rehearsal

*Planned feature. Slice 1 (GL1-GL5, a minimal GL6 diff, SG1-SG3 without code checks, SG5 for math, SG8) is built; [PROJECT.md](../PROJECT.md) records its state. The rest is not built. Audience: anyone implementing it, and learners deciding whether it fits how they study. Status and order live in [ROADMAP](archive/2026-12/ROADMAP_2026-12-11.md#interactive-study-guides-and-exam-rehearsal).*

## The problem

Most courses and certifications hand you some kind of review: a problem set with no key, a packet with an answer key, a grammar sheet, a list of terms and possible short-answer questions, an exam blueprint. A good study guide built from it (by you, a classmate or an agent) teaches well, but on paper or in a PDF it can't:

- check your answer, or run your code to check a prediction
- give you a fresh version of a problem you already memorized
- remember which parts you have down and which you keep missing
- notice that the instructor posted a new review two days before the exam
- tell you what the exam will actually feel like

Lumen can do all of that without an account, network or AI. This plan adds two **separate** features on one shared layer.

| | Interactive study guide | Exam Rehearsal |
|---|---|---|
| Job | Learn and repair gaps at your own pace | Practice the real exam under its real conditions |
| Surface | The guide itself, with checks built in | The existing quiz runner's exam mode, set up to match the real exam |
| Feedback | Immediate, step by step, explanation first | Held until you submit, then a map of what you missed |
| Adapts by | Collapsing what you know, reopening what you missed with a fresh variant | Choosing what to rehearse next from misses and exam dates |
| Hands off to | "Weak spots" view feeds a rehearsal | Every miss links back to its guide block |

## Who it is for

- **A student with an instructor's review.** Import the review, turn it into an interactive guide, rehearse the final in its announced format.
- **A self-learner with a textbook chapter.** No instructor guide; the guide is written from sources, and rehearsal uses a format the learner defines.
- **A certification candidate.** The exam has a published blueprint (domains, item counts, time). Rehearsal follows the blueprint; the guide covers each domain.
- **A language learner.** Grammar patterns with hideable columns, translation drills that check the required pattern, word glosses and audio from the existing reader.
- **A study group or tutor.** One person builds the guide; everyone studies their own copy with their own attempt history. Nothing is shared unless someone exports it.

The feature must work for all five with the same records. Nothing in it assumes a particular school, subject, exam format or language.

## How it fits what Lumen already has

| Need | Existing piece | Reuse |
|---|---|---|
| Guide format | Lesson studio `lumen-study-sheet-1` (`studio/core/study-sheet.ts`), its validator, renderer and the `lumen-study-sheet` skill | The interactive guide is the study sheet, extended to a v2 schema. Styles, lessons, worked steps, Teach lines and `readings` carry over. |
| Reading Markdown guides | Folder lesson reader | A Markdown lesson can embed or link a sheet. Plain Markdown guides import through an agent skill. |
| Item status | Draft, reviewed, verified, disputed, retired | Same statuses. Only the learner promotes an item. |
| Honest progress | Ordering by your own history, no readiness score | No readiness percentage, ability score or pass prediction. |
| Teaching order | [Teaching guidance](TEACHING-GUIDANCE.md) | Explanation is available first. Trying before reading is an option you choose, never the price of an explanation. |
| Timed, deferred-feedback runs | Quiz runner exam mode, countdown, resume after restart | Exam Rehearsal configures that runner. It is not a second runner. |
| Question formats | The nineteen existing formats | Checks and rehearsal parts reuse them before adding any. |
| Agent delivery | MCP server and reviewed backup import ([contract](BACKGROUND-MCP.md)) | Agents deliver guides and items through the existing reviewed-import path. |
| Document intake | [PDF and Word intake](DOCUMENT-INTAKE.md) | The instructor's original review is kept as a source with page references. |

**Format decision.** The guide is a study sheet v2, not a new Markdown block language. The sheet already has a schema, validation, a printable render and an authoring skill. Rejected: inventing fenced Markdown blocks, which would be a third format to validate and print.

## Shared guide layer (GL)

| ID | Requirement | Done when |
|---|---|---|
| GL1 | **Guide source.** Keep the original review (file, page references, author, posted and retrieved dates) as a local source. It is never uploaded or redistributed by Lumen. | Importing the same file twice is idempotent. A changed file becomes a new source revision. |
| GL2 | **Items.** Split a guide into items with stable IDs that keep the source's own numbering and point to an exact source location. | Every item resolves to one source location; items without one stay drafts. |
| GL3 | **One attempt history.** Shared by both features. Each attempt records the item revision, surface, mode (read, practice, timed), response, and where the mark came from: computed key, printed key, self-mark, or proposed AI feedback. | AI feedback is never stored as a mark. Self-marks are labeled. |
| GL4 | **Course policy.** The learner sets, per course: whether AI help is allowed, which items are collected or graded work, and any exam window. Collected work is never solved, keyed or used as a generator seed. During an exam window the course's guides and rehearsals lock. | Synthetic tests: a collected item gets no generated key or worked answer; a locked course refuses to open during its window. |
| GL5 | **Disputed keys.** When the source allows two readings (the sheet's `readings`), the item imports as disputed with both. | Disputed items stay out of scheduling and rehearsal scoring until the learner resolves them. |
| GL6 | **Revisions and diff.** A re-imported review shows added, changed and removed items. Attempts stay pinned to the revision they were made on. | A changed synthetic guide shows its diff, keeps old attempts and adds no duplicates. |
| GL7 | **Exercise families.** Optional generators for an item type (for example modular reduction, a checksum digit, a sequence term, a code trace) with stored seeds, resolved instances and computed keys. Author tests run separately from learner attempts. | A family whose author tests fail cannot serve variants. |
| GL8 | **New-review notice (later).** Optionally notice a new file in a source folder the learner linked and propose an import. Detection only. | Never downloads, imports or signs in on its own. |

## Interactive study guide (SG)

| ID | Requirement | Done when |
|---|---|---|
| SG1 | **Study sheet v2.** Adds item references, check specs, optional exercise family, and policy tags to `lumen-study-sheet-1`. v1 sheets still open and print unchanged. | A v1 sheet and a v2 sheet both validate, render interactively and print, with answers moved to an answer section in print. |
| SG2 | **Explanation-first reveal.** Worked steps reveal one at a time. "Try it first" hides the steps until an attempt or an explicit reveal. | Every explanation is readable without attempting anything. |
| SG3 | **Checks.** Numeric, expression and short-text checks use existing answer formats. Code checks run in one in-app Python runtime, offline after first load. | A runtime failure shows "could not run", never "wrong". |
| SG4 | **New numbers.** Items with a family offer a fresh variant with the same worked structure and a computed key. | Variant keys come from the family, not from generated text. Seeds are stored. |
| SG5 | **Subject widgets.** Fillable trace tables, predict-the-output boxes, pattern tables with hideable columns, translation boxes that check a required pattern, short answers that reveal a model answer plus a checklist of required parts for self-marking. Chinese glosses and audio come from the existing reader. | Each widget's state survives reload and backup restore. |
| SG6 | **A guide that adapts.** Sections you answered correctly on a later return collapse to one line. Sections with misses stay open and offer a variant. A "weak spots" view gathers only missed and shaky items. | Collapse state is derived from attempts, never stored as a score. Everything can be expanded. |
| SG7 | **Revision marks.** After a re-import, new and changed blocks are marked. | Visible on first open; old attempts stay with the old revision. |
| SG8 | **Authoring skill.** A `lumen-study-guide` agent skill (or an extension of `lumen-study-sheet`) turns any review into a v2 sheet: keeps the source's numbering, works and checks every answer, marks disputed readings, respects GL4 policy, and never copies an open assignment or exam. | The skill produces a valid v2 sheet from the synthetic example review. |

## Exam Rehearsal (XR)

| ID | Requirement | Done when |
|---|---|---|
| XR1 | **Exam profile.** Date or window, duration, aids, and parts with formats, counts and points, each linked to where the instructor or blueprint says so. Unknown fields stay visibly unknown. | Setup shows unknowns as unknown. Rehearsal never invents a format. |
| XR2 | **Rehearsal builder.** Assembles a rehearsal from reviewed items and family variants matching the profile's parts and points, preferring unseen and previously missed items. | No draft, disputed or collected item enters. Point totals match the profile. |
| XR3 | **Timed run.** The existing exam mode with a total countdown, part navigation, deferred feedback and incomplete-submission confirmation. Long written parts (essay, translation) are self-marked against the guide's rubric after submission. | A reload mid-run resumes with the right remaining time. |
| XR4 | **Miss map.** Results by part and by guide section; each miss opens its guide block. | Every link opens the right block in the revision used. |
| XR5 | **Session planner.** For courses with exam profiles, propose sessions working back from exam dates, ordered by how soon the exam is, then missed and unseen items, then the exam's weight, mixing courses. Each proposal says why it was chosen. | Proposals are suggestions only, with no readiness number. Removing a profile removes its sessions. Built December 5: Today's "Before your exams" (`src/session-planner.ts`, `src/session-planner.test.tsx`, `scripts/verify/xr6-lock-proof.mjs`). |
| XR6 | **Exam lock.** A take-home or closed-note window from the profile triggers the GL4 lock. A window with no end locks until start plus the known duration (when the start has a time) or through the end of the start's day (decision to confirm, December 5). | Synthetic test of lock and unlock times (`src/xr6-profile-lock.test.ts`). |

## Order

1. GL1-GL5 with synthetic fixtures.
2. SG1-SG3 and SG5 for one subject whose answers can be checked automatically (math or programming), plus SG8 so guides can be produced.
3. One GL7 family with SG4, then SG6, SG7 and GL6.
4. XR1-XR4, then XR5 and XR6.
5. GL8 last, only for a folder the learner linked.

## Acceptance

Use synthetic guides only; real course material stays out of the repo. Ship one synthetic example review and its v2 sheet beside `studio/examples/counting-demo.sheet.json`.

- **Guide gate:** import the example review, read with explanation-first reveal, answer one numeric check and one code check, request a variant, reload, restore a complete backup into an empty profile, re-import a changed revision and see the diff with attempts kept.
- **Rehearsal gate:** build a rehearsal from a synthetic profile, reload mid-run, submit, follow a miss to its guide block.
- **Policy gate:** a collected item and a locked exam window behave as GL4 says.

Automated checks don't establish usefulness. A learner's verdict after real use is recorded separately.

## Open questions

- Which Python runtime (Pyodide is the current reference) and how large an offline download is acceptable.
- Whether essays and translations may get optional AI feedback, labeled as a proposal, after submission.
- Whether a study group should be able to export a guide without its attempt history, and how instructor material is excluded from that export.

## Not in scope

- Readiness scores, pass predictions or calibrated ability estimates.
- Solving, keying or generating against collected or graded work.
- Uploading or redistributing instructor material.
- A second Python runtime, a second quiz runner, or a widget plugin system.
