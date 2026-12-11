# Lumen product direction

<a id="sequence-and-acceptance-gates"></a>The [December 11 coverage map](docs/ROADMAP-COVERAGE-2026-12-11.md#roadmap) owns the sequence. [Project state](PROJECT.md) records what has landed and what the supervisor may merge.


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
