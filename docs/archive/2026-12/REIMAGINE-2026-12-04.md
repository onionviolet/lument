# Reimagine pass: the areas that don't serve the goal

*Type: proposal. Audience: the owner (decisions) and whoever implements the study guide and Exam Rehearsal. December 4, 2026, on `main` at `6ddffcf`. The decisions section was accepted December 4, 2026; the rest remains a proposal until built.*

**Short version.** Lumen's foundation fits its goal: one-question runner, source citations, local saves, backups and resume. Five areas fight the goal, and four get redesign options below. The biggest structural call: **make the interactive guide the home of a course that has one, not the home of the app.** Today stays the app's entry and points into guide sections. Quick sets keep working with no course or guide.

Read for this pass: the product contract in `PROJECT.md`, `ROADMAP.md` (product outcome), `ONE-SHOT-PROMPT.md` and its three briefs, [UI feel rules](../../UI-FEEL-RULES.md), [teaching guidance](../../TEACHING-GUIDANCE.md) and the [study guide and Exam Rehearsal plan](../../STUDY-GUIDES-AND-EXAM-REHEARSAL.md). I also read three earlier local navigation audits (November 1, November 23 and December 1, 2026). The December 1 audit proposes a course-first sidebar and is waiting on the owner's choice. This pass builds on that proposal and doesn't redo it.

## How the walk was run

- Production build (`npm run build`) served by `vite preview` on port 5197. Headless Chrome at 1280×860, with a fresh browser profile per run.
- Synthetic data only: the built-in sample courses, then the generated EMT proof fixture (`work/emt-proof/emt-synthetic.lumen.zip`, 153 synthetic questions) restored through Settings.
- Journeys: first launch, add a pasted source, get questions out of it, browse each Practice and Library tab, open a course, start a practice quiz and check an answer, start Learn on a set, return a day later (faked clock), and back up.
- Limits:
  - Desktop browser only, so no lesson reader, folder backups or native window.
  - No human run.
  - The scripted quiz stopped at an ordering item. The end-of-run summary and "Practice missed" are described from `src/QuizRunner.tsx:483-605`, not from a capture.

## What works and should survive

- **The quiz runner.** One question per screen, a sticky Check bar, crossed-out options, source citation and return, and resume after reload. Keep it as the only runner, which the plan already requires.
- **The save line.** "Saved on this device" and the backup age are always visible.
- **Today's Continue rows.** They resumed both a Learn session and a quiz the next day (`now-today-next-day.png`).
- **Source revisions, item statuses and honest counts.** There is no readiness score anywhere.

## Ranked findings

| ID | What fights the goal | Evidence |
|---|---|---|
| **F1 Four practice doors over two kinds of record** | Practice has four tabs: Study sets, Practice quizzes, Grouped decks and Question collections. Underneath there are two record types, cards in sets and questions in collections. Grouped decks is a third view over both. Question collections mixes authoring, drafts, import and practice. To start practicing, a learner has to know how the material is stored. The November 1 audit named the same cause ("navigation exposes storage before learning intent"). The December 1 course-first proposal narrows this to Cards and Quizzes inside a course but keeps the split. | `src/routes.ts:41-58`. Captures: `now-grouped-decks.png`, `now-source-to-questions.png` |
| **F2 The guide's planned home is a print preview inside the AI page** | Today a study sheet opens from Library › Learning studio, inside a closed "Open a study sheet file" box. That page leads with "AI assistance is off". The sheet renders as a sandboxed print-preview iframe with no checks. Sources, folder lessons and study sheets are three separate reading surfaces. If the interactive guide lands here, a feature that needs no AI inherits an AI framing, and it sits three clicks from where the learner studies. | `src/AIWorkspace.tsx:336-354`, `src/StudySheetView.tsx`. Capture: `now-learning-studio.png` |
| **F3 Starting a quiz is a filter form, with a subject-specific exam mode inside it** | On first launch Practice quizzes is 2,311 px tall. It shows 13 controls before a disabled Start, because the sample courses have cards but no reviewed questions. The "Practice target" select swaps the whole page to "EMT · AAOS chapters and NREMT exam tools", with its own Start, Coverage, Items and Evidence tabs and a 120-item mock exam. `QuizHub.tsx` has 39 lines that mention EMT. The Dec 4 plan says nothing may assume a particular exam, and its exam profile (XR1) is the general form of this target. | `src/QuizHub.tsx:101-172, 274`. Captures: `now-quiz-hub-first-launch.png`, `now-quiz-hub-emt-target.png` |
| **F4 Today knows what to resume, not what to do next, and disagrees about what is due** | On first launch with four sample courses, Today reads "Nothing scheduled for today" and 0 cards due, and offers only Browse study sets and Quick capture. The next day, with the 153-question synthetic bank restored, it offers only the two resume rows. Each EMT collection tile says "30 questions · 30 due", because the tile counts untried questions as due. Today counts only questions already attempted. This is the same class of bug as the November 23 audit's F1 due-count mismatch. Material that has never been studied and an upcoming exam date never reach Today. The December 1 proposal ranks Today into one list, but its rows still come from resume, due and readings. | `src/TodayPage.tsx:28-60`, `src/weak-spots.ts:8-14` (attempted only), `src/Assessments.tsx:655-660` (tile count). Captures: `now-first-launch.png`, `now-today-next-day.png`, `now-source-to-questions.png` |
| **F5 Getting practice out of new material loses its place** | A pasted source offers one practice action, "Create questions from passage". That button carries the passage over but lands on Question collections with the "Create from a source passage" section closed whenever any collection exists. Without AI, a source gives no route to cards. Its selection toolbar offers Highlight, Make questions and Ask. | `src/Library.tsx:988-1055`, `src/Assessments.tsx:495`. Capture: `now-source-to-questions.png` |
| F6 Course page has six tabs and its overview offers one set | Already covered by the December 1 proposal (Overview, Readings, Cards, Quizzes, More). This pass only adds where the guide sits (A, D below). | `src/CourseHome.tsx`. Capture: `now-course-home.png` |

**Smaller issues, for a later fix pass:**
- The header "Create set" duplicates the page button and the sidebar "+". The December 1 proposal's F5 counts five add buttons.
- An active quiz keeps the four Practice tabs above it.
- The save bar's "Back up" opens Settings, where a second click downloads. That's acceptable, but it could download directly.

## Area A: where the learner starts, and whether the guide becomes the main entry

**The default answer:** keep Today as a dashboard and add more cards to it. **The assumption behind it:** every learner's work is a pile of independent sets. The plan's own learners don't work that way. They have a review packet and an exam date, and the packet already orders the work.

| Option | What changes | Cost |
|---|---|---|
| **A-O1 Today gets a "Start here" row** | Add rows for untouched material and exam countdowns to Today (or to the December 1 Next-up list). | Smallest. Today keeps pointing at containers (sets and collections), so F1 stays. |
| **A-O2 The guide is the course's home (recommended)** | When a course has a guide, its first tab is the guide. On the left is the outline with section states derived from attempts: new, shaky, missed, known. On the right is the selected section, explanation first. Today's rows point to guide sections, each saying why it was picked (XR5). A course without a guide keeps today's Overview. App entry stays Today. | A new route and a guide view, plus deriving section state from attempts (SG6). No change to the model beyond what the plan already needs. |
| **A-O3 The guide is the app's home (unusual)** | Lumen opens straight into the current guide, like opening a notebook to the last page. Sets, quizzes and sources become drawers reached from blocks. Today shrinks to a strip above the guide. | Breaks the contract that quick sets work without a course. It needs a fallback for learners with no guide, which makes two homes. It depends on a feature that doesn't exist yet. |

**Recommendation: A-O2.** The contract line that decides it: "Quick sets must stay useful without a course, an agent or AI." A-O3 fails that line for anyone without a guide, and the guide isn't built yet. A-O2 gives guide-led learners the same experience as A-O3 one click in, through the course row or Today's first row.

What A-O2 changes:

- **`src/routes.ts`:** a new `guide` page, course-scoped. Allowed during a test only if the course has no exam lock (GL4).
- **Hash links:** add `#page=guide&course=…&guide=…&block=…`. Existing `#page=` links and MCP `open_lesson` stay valid, because this only adds a page. Old `#page=courses&course=…` links still open the course and show the guide tab first.
- **Today:** Next-up rows can target a guide block. The reason text comes from attempts and the exam profile. There is still no score.
- **Course page:** "Guide" is added ahead of Overview when a guide exists. Under the December 1 grouping the tabs read Guide, Readings, Cards, Quizzes, More, and Overview's counts move into More.
- **Quiz runner:** each miss links to its block (XR4) through `block=`.

**What would reverse this.** If, in real use, most study sessions start from one course that has a guide, A-O3's one-click saving is worth its cost. The smallest test: with the owner's approval, count read-only how many sessions in the profile started from course material versus loose sets. Or keep a one-week log once the guide ships.

## Area B: four practice doors

| Option | What changes | Cost |
|---|---|---|
| **B-O1 Two doors (recommended now)** | Practice gets two tabs, Cards and Questions. Grouped decks becomes a "Group by" view on Cards. The question collection editor, drafts and import move under Library as "Make questions". Practice quizzes becomes the start panel of the Questions tab (Area C). | Mostly routing and labels. The proofs that navigate by tab name (`scripts/verify/sidebar-nav.mjs`) need their table updated. Matches the December 1 course tabs. |
| **B-O2 Split by verb** | Practice is one list of everything you can practice, cards and questions mixed with type badges, plus one start sheet. Library owns all making and editing. | Bigger. It mixes evidence types in one list, and the November 1 audit warned that one screen must not imply shared evidence. |
| **B-O3 Practice items, not containers (unusual)** | No container picking. A practice run is always a query over items: course, objective, guide section, missed, due. Sets and collections become where items came from, not where you go. "Practice this section" in a guide is that query. | It changes how learners think about their material, and set-owning learners may feel their sets disappear. Best reached gradually through guide sections. |

**Recommendation: B-O1 now, and B-O3 only through guide sections** ("Practice this section", "Make cards from this section" in the prototype). Moving authoring to Library also fixes F5's lost place: "Create questions from passage" opens the maker with the passage already loaded, beside its source.

## Area C: starting a quiz, and the EMT target

| Option | What changes | Cost |
|---|---|---|
| **C-O1 Starts first, filters behind Customize (recommended)** | Four starts that each say what they'll run: Missed last time, Due today, Something new, Mixed 10. The current filter form moves unchanged into "Customize". An empty start explains what's missing and offers the next step instead of a disabled button. | One component. Filters and saved builder state stay as they are. |
| **C-O2 The EMT target becomes an exam profile (recommended with C-O1)** | The Practice target select goes away. EMT becomes a course with an exam profile (XR1). Its Coverage, Items and Evidence tabs become profile views any course can use, and the 120-item mock exam becomes a Rehearsal (XR2-XR3). | Real work. The EMT blueprint tags, Virginia separation and mock-exam builder must move behind the profile without changing scores or history. It needs the XR1 records, so it waits for the guide layer's owner. |
| **C-O3 No quiz page (unusual)** | One sentence-style start, for example "10 questions · from Counting · missed first · feedback after each". It appears wherever material is: a guide section, a source, a course, a miss list. The Practice quizzes page goes away. | Fastest from context, but it loses the cross-course view that the November 23 audit kept on purpose. |

**Recommendation: C-O1 now and C-O2 as the first Exam Rehearsal slice.** C-O2 is where Lumen's one subject-specific mode becomes the general feature the plan asks for.

## Area D: where guides and reading live

| Option | What changes | Cost |
|---|---|---|
| D-O1 A Guides tab in Library | Lowest effort. | Guides end up beside the AI page and away from the course, so F2 stays. |
| **D-O2 Guides live in the course, and the studio becomes an action (recommended)** | A guide opens from its course (Area A) and, when it belongs to no course, from a Library list. Learning studio stops being a destination. Its actions appear where the material is ("Make a guide from this source", "Explore with AI" already sits on the source page). The study sheet viewer stays as the print rendition. | Moves the studio's sheet box. The AI flow itself is unchanged. |
| D-O3 One reader (unusual) | An imported review is a source, and the guide is that source's interactive layer: open the review and switch to Guide view, with each item anchored to its page (GL1-GL2). The source reader, folder lessons and guides share one reader shell. | The deepest fit with "every item resolves to one source location". It also merges three readers, which is a large change to proven code. |

**Recommendation: D-O2 for where the guide mounts, and D-O3's split view as a later step.** The split view means a guide block can open its source page beside it, the way quiz citations already do. A note with this recommendation is with the slice-one session.

**How this fits study guide slice one (PR onionviolet/lument#4).** Slice one gives the guide its own route, `#page=guides`, and a separate interactive component (`src/StudyGuides.tsx`). The print view stays available, so this pass agrees with that part. Slice one shows guides as a fifth "Study guides" tab in Practice, which adds a door to F1. The recommendation for the next slice:
- Keep the route.
- Reach a guide from its course's Guide tab (A-O2), with a Library list for guides in no course.
- Remove the Practice tab once those two entries exist.
- Add `guide=` and `block=` to the hash so Today rows and quiz misses can open one block (XR4).

## Prototype

[`assets/reimagine-2026-12-04/prototype.html`](../../assets/reimagine-2026-12-04/prototype.html) is a standalone page. GitHub shows it as source, so open the file from a local checkout in a browser. It uses the parchment tokens copied from `src/style.css` and only the synthetic counting-demo sheet content. All behavior is simulated, and the page says so. It covers A-O2, B-O3 through sections, and C-O1 with C-O2:

- **Today:** a ranked Next-up list where each row says why it's there. The first row opens a guide section.
- **Course › Guide:** an outline with section states, then explanation first. The "Idea, Spot it, Move, Trap" lesson comes before the items. A wrong answer opens the worked steps. "New numbers" makes a fresh variant. A disputed item shows both readings and stays out of scoring. Known sections start collapsed. "Weak spots" gathers missed and shaky items.
- **Practice:** four starts, Customize closed, and a Rehearse card where unknown exam fields stay visibly unknown.

| Now | Prototype |
|---|---|
| ![Today on first launch](../../assets/reimagine-2026-12-04/now-first-launch.png) | ![Next-up list](../../assets/reimagine-2026-12-04/proto-today.png) |
| ![Learning studio with a closed study sheet box](../../assets/reimagine-2026-12-04/now-learning-studio.png) | ![Guide section after a miss](../../assets/reimagine-2026-12-04/proto-guide-miss.png) |
| ![Quiz hub with the EMT target](../../assets/reimagine-2026-12-04/now-quiz-hub-emt-target.png) | ![Practice starts and rehearsal](../../assets/reimagine-2026-12-04/proto-practice.png) |

The same comparison at 1280×860 showed that:

- Today's first action is marked and opens the right section in one click.
- The guide puts the missed item and its steps on one screen.
- Practice offers a runnable start without any form.

What it doesn't show:

- Real data, phone width, keyboard flow and a person using it.
- Whether section states derived from attempts feel fair. The states in the prototype are hard-coded.

The `now-today-next-day.png` capture was taken in the same tab as the backup restore, so it still shows that restore's notice. In a fresh tab after a reload, the notice was gone.

## Decisions for the owner

Accepted December 4, 2026. The owner delegated the calls ("do what fits my goals the best"), so each one takes the recommendation that keeps quick sets working without a course while making course-led study, the owner's main use, the shortest path.

| ID | Decision | Accepted |
|---|---|---|
| D0 | Course-first shell (December 1 navigation audit, O1) vs activity grouping (O2) | **O1, staged.** The first stage counts linked and unlinked sets in a read-only copy of the real profile. If most sets are unlinked, ship the location bar and Today list first and hold the sidebar change. |
| D1 | Guide as the app's home (A-O3) or the course's home (A-O2) | **A-O2.** Today stays the app's entry. A course with a guide opens on its Guide tab. |
| D2 | Two practice doors, Cards and Questions, with authoring moved to Library (B-O1) | **Yes**, built with D0's course tabs. B-O3 only through "Practice this section" in guides. |
| D3 | Retire the EMT "Practice target" into an exam profile (C-O2) | **Yes**, as the first Exam Rehearsal slice. Scores and history must not change. |
| D4 | Learning studio becomes actions on material, not a destination (D-O2) | **Yes.** The Practice "Study guides" tab goes once the course Guide tab and Library list exist. |

**Why not the alternatives.** A-O3 breaks "quick sets must stay useful without a course". B-O2 mixes evidence types on one screen. C-O3 loses the cross-course quiz view. D-O3 merges three proven readers; its split view stays a later step.

**Build order.** (1) D0 stage one plus C-O1 and the F5 fix. (2) D0 shell with D1, D2 and D4. (3) D3 with XR1-XR4. Each stage is its own PR.

C-O1 (starts first) and the F5 fix (open the passage section) need no decision. They are ordinary UI fixes under the feel rules.

## Not in scope

No change to `src/model.ts`, `src/db.ts`, `studio/` or the README. No real learner data was opened. No rewrite.
