# Lumen UI rethink, December 14, 2026

*Proposal by Claude (W-LUMEN2), 2026-12-14. Nothing here is a decision until Weibao says yes. Branch `claude/lumen-ui-rethink-1214`, cut from `ff63a62`. Synthetic profile only; the installed app was not touched.*

His words, Dec 14 (codex:01a2719e, 00:39): "For lumen we can work on improving it from the groudns up for what itis? the UI still doesnt fit what is needed? we can trim the excess and more?" The relayed brief adds: open material simply, explore variations, practice, return to the same place, move setup and admin out of routine study, and keep quick sets, sources, backups and history reachable. His Dec 8 and Dec 12 lines keep the visual style, short rote familiarization and a simple flow.

Look at [the compare sheet](assets/ui-rethink-2026-12-14/compare-1440.png) first.

## Recommendation

This trims the outer shell, and since Round 2 the inner page of guide courses: a course with a study guide opens as Desk inside the shelf, with no course picker, tab row or browse buttons. A course without a guide still opens the old course page with all of them (F7), so the rest of the inner excess is the next decision.

Try the **study shelf** as Lumen's shell. One shelf lists your material and where you were. The open material fills the page. Setup and upkeep sit behind one Workshop menu at the foot of the shelf. Built behind a reversible switch (`?shell=study`, or Settings, Layout). The classic sidebar is still the default.

Action, result, next action, from a cold launch after checking Settings yesterday:

1. Launch. The Mandarin lesson opens at item 3 of 12, where you left it. The classic shell reopens Settings.
2. Click **Flip** beside a card set. The first card is on screen. The classic route takes 4 clicks: Practice, the set, Flashcards, Start. Flip again later and the same unfinished pass resumes.
3. Open **Workshop**, then **Settings and backup**. The first thing on that page is **Back to Study lab lessons**, which returns to item 3.

## What was wrong with the current screens

| # | Finding | Evidence |
|---|---|---|
| F1 | Today, the front door, shows no material. It is a grid of buttons that send you elsewhere: 33 controls on first launch, 41 with courses. | `before-0-first-launch` |
| F2 | Relaunch restores whatever page was last open, including Settings. Returning to "the same spot" breaks whenever admin was the last thing you touched. | walk: classic lands on "Settings & backup", shelf lands on "At the train station", Skim 3 / 12 |
| F3 | Rote familiarization is four clicks from launch, through Practice and a mode chooser. | walk: 4 clicks classic, 1 shelf |
| F4 | Two search boxes, three backup reminders (save bar, sidebar, Settings) and a header holding theme, avatar and Quick capture. Practice and Library hubs add tab rows over every page. | `before-*` frames |
| F5 | There are three study surfaces: the classic shell, Desk behind `#desk` with its own root, and file study. Desk does the guide course best and cannot be reached from the sidebar. | `before-desk-course` |
| F6 | Restoring a backup that contains the built-in sample courses into a profile that already has them duplicates all four samples. Confirmed on the classic route too, so it predates the shelf. The shelf hides samples once you have your own courses. | walk `classic.restoredCourseTitles` |

The incumbent does some things well, and the shelf keeps them: a file lesson keeps its item across a cold launch, the hash carries every position, and the parchment look and display type are liked ("The visual style is good").

## Options compared on the same task

Task: open the Mandarin lesson, skim to item 3, check a setting, relaunch the next day, then flip a quick set.

| Option | Unit of work | Launch lands on | Quick set to first card | Wide formats (sort, tables) | Admin | Cost and risk |
|---|---|---|---|---|---|---|
| O0 Keep classic, apply the Dec 11 cut list | page in a hub | last page, including Settings | 3 to 4 clicks | full page, unchanged | sidebar foot | Cheapest. Keeps the hub structure he called too complex. |
| **O1 Study shelf (built)** | a material and your place in it | last study place, never admin | 1 click (Flip) | full page, unchanged | one Workshop menu | Small change to `App.tsx`. Inner pages still carry their old chrome (F7). |
| O2 Places as tabs | an open place (material plus position) | the tabs you left open | 1 to 2 clicks | full tab | a pinned Workbench tab | Adds a window manager he never asked for. Tab clutter fights "simple". |
| O3 Variation atlas (unusual) | a pattern: question type, word family, contrast | atlas tile of the last material | 1 click, if lists cluster well | a tile zooms to full canvas | small corner menu | Closest to his "familiarizing of question types and possibilities". Needs pattern tagging that does not exist; a pasted list may cluster badly and break "works immediately". |
| Desk (`#desk`, Dec 11) | a spot in a guide | last guide spot | not covered | panel widens | none (links back to Lumen) | Best guide-course page. A separate root with no quick sets, lessons or admin. |

An unanchored pass (sonnet, given only his quotes and the before frames) proposed O1, O2 and O3 independently and recommended O1. Desk is treated as an incumbent here, not as the new idea.

**Why O1.** It is the only option that opens a pasted list as fast as course material and never resumes into admin. It also keeps every existing page and format working. O3 is the most interesting, so its tile view could later become how a course page looks inside the shelf, not the shell itself.

## What the shelf removes and where things went

| Before | Now in the shelf |
|---|---|
| Today dashboard as the launch page | Launch resumes the last study place. On a brand-new profile with no place yet, it still opens Today (`after-0-first-launch`). Due counts sit at the top of the shelf. Today stays under Workshop, "Today overview". |
| Practice and Library hubs with tab rows | Shelf sections: Continue, Lessons, Courses, Card sets (with Flip and the owning course), Reading and questions. Sample courses and sets show only until you have your own. |
| Header search, sidebar search | One **Find** (⌘K palette) |
| Save bar, sidebar and Settings backup reminders | One dot on Workshop, with the status inside the menu. Settings still shows the full backup state. |
| Theme and avatar header | Workshop, Dark theme |
| Settings, Recently deleted, Progress, Make questions, Study guides, Learning studio, All courses | Workshop menu, each one click |
| Set folders and grouping | "All sets and folders" link under Quick sets; the Group by toggle stays on that page |

## Verification, scripted browser only

Evidence level is scripted browser on a production build in headless Chrome with fresh contexts. No installed, native or human evidence exists.

- Matched walk `scripts/verify/study-shelf-walk.mjs` PASS (run after `npm run build`). With the admin-skip on relaunch removed, the same walk fails with "Settings & backup" where "At the train station" was expected. Walk details: cold relaunch after Settings returns to Skim 3 / 12. Keyboard-only path: Workshop opens with focus on its first item, arrows move, Enter opens Settings, focus lands on main, Tab reaches "Back to Study lab lessons", Enter returns to 3 / 12, and Escape returns focus to Workshop.
- Explore, drill and return: choose a case in Compare 才 and 就, check an answer, leave to flip a card set, then come back through Continue. The same stem and verdict are on screen (`after-3b-drill-returned`).
- Keyboard only, beyond Workshop: Tab from the page reaches Flip after 37 presses, Enter starts it, Space flips, 16 more Tabs reach the lesson, and the arrow keys step it (3 / 12 to 4 / 12). ⌘K Find is the shorter keyboard route. The Tab count is a cost of a long shelf.
- Axe on the shelf with Workshop open: 0 violations. `study-shell.css` is not covered by `ui-feel.test.ts`, which reads only `style.css`. It was hand-checked: radius tokens, `--fast` and `--ease`, hover inside `@media (hover: hover)`, no `!important`.
- Flip twice on the same set resumes one session rather than adding a second. Flip also records Flashcards as that set's remembered mode, like any other start.
- Adjacent case: a quick set with no course, flipped and left, appears under Continue after relaunch and reopens the same flashcard session.
- Recovery: download a complete backup through Workshop, then restore it into an empty profile through Workshop. Both synthetic courses return, and the file lesson returns at Skim 3 / 12 (asserted).
- Gates with the switch off: `vitest` 1328 passed, 11 skipped (3 new shelf tests). `npm run proof` exit 0, axe 0 violations. `rehearsal-studio-proof.mjs` 10/10 PASS (run before the last shelf-only edits, which touch only flag-on code).
- Frames are distinct by hash. The Desk frame was retaken on its own document with `.desk-shelf` asserted, after the first capture wrongly showed file study.

## Round 2: Desk inside the shelf (D2 trial) and the phone

Coordinator review of Dec 14 asked for three things behind the same switch: Desk inside the shelf, the phone at 390 x 844 with touch, and the missing Dec 8 chat line.

**Desk inside the shelf.** With the shelf on, a course with a study guide opens as Desk's outline, page and drill panel in the page area. Desk's own header, "Open Lumen" link and course picker go, because the shelf already does those jobs. Readings, Cards and Quizzes for the course become jumps in the location bar above the Desk; the first embedded build had no way to reach them from the course. The standalone `#desk` route is unchanged. The embedded spot is kept per course in local storage, not in the address, so scrolling does not fill history. Course tabs other than Guide still open the old course page.

Same fixture, same task (open Number theory, put Q2 at the top, drill Q2 and its neighbours to Finish, come back, cold relaunch), each run from a fresh profile with `.desk-shelf` and `#guide-item-Q2` asserted before every capture. `scripts/verify/study-shelf-desk-walk.mjs`, PASS at both sizes:

| | Standalone Desk 1440 | Shelf Desk 1440 | Standalone Desk 390 | Shelf Desk 390 |
|---|---|---|---|---|
| Clicks from launch to the drill | 1 (Drill) | 2 (course, Drill) | 3 (Course, Q2, Drill) | 5 (Shelf, course, Contents, Q2, Drill) |
| Reading column width | 824 px | 562 px | 390 px | 352 px |
| Q2 moved after the drill | 0 px | 0.2 px | 0 px | 0.2 px |
| Cold relaunch reopens | Q2 | Q2 | Q2 | Q2 |
| `main` landmarks | 1 | 1 | 1 | 1 |
| Page scroll under the Desk | 0 | 0 | 0 | 0 |
| Relaunch spot, read again after 1.2 s; Q2 moved | Q2, 0 px | Q2, 0 px | Q2, 0 px | Q2, 0 px |
| Axe, all rules incl. colour contrast | 0 | 0 | 0 | 0 |

Frames, all from the final build: [`d2-standalone-1440`](assets/ui-rethink-2026-12-14/d2-standalone-1440.png), [`d2-shelf-1440`](assets/ui-rethink-2026-12-14/d2-shelf-1440.png), [`d2-shelf-1440-returned`](assets/ui-rethink-2026-12-14/d2-shelf-1440-returned.png), [`d2-standalone-390`](assets/ui-rethink-2026-12-14/d2-standalone-390.png), [`d2-shelf-390`](assets/ui-rethink-2026-12-14/d2-shelf-390.png), [`d2-shelf-1440-relaunch`](assets/ui-rethink-2026-12-14/d2-shelf-1440-relaunch.png), [`d2-shelf-1440-readings`](assets/ui-rethink-2026-12-14/d2-shelf-1440-readings.png). The compare sheet's last row now pairs the standalone Desk with Desk inside the shelf.

The 1440 shelf run answers its first drill question by keyboard (1, then Enter), so Desk's keys still work beside the shelf's. After relaunch, the shelf run opens Readings from the location bar and comes back to the Guide at Q2 (adjacent case).

Axe could not scan any Desk guide column, standalone included: the figures are script-less sandboxed iframes and axe waits on them forever. The walks run axe in the top frame only (`setLegacyMode`, `iframes: false`), so figure insides are not scanned. No earlier proof ran axe on Desk at all.

What it costs: the reading column loses about 260 px at 1440 to the shelf, and on the phone three bars stack above the guide (shelf bar, crumb, Contents). What it buys: one surface instead of two for guide courses, with quick sets, lessons and Workshop one tap away from the guide. Fixed on the way: the first embedded build kept Desk's three desktop columns on the phone, squeezing the guide to about 200 px, and had no way to open the outline. The walk now asserts the reading width. The phone also had the page scrolling 38 px under the Desk; the walk now asserts no page scroll at both sizes.

**Phone, 390 x 844, touch.** The shelf becomes a drawer behind a "Shelf" bar that names where you are. `scripts/verify/study-shelf-phone-walk.mjs` (touch context, taps only), PASS: launch shows the bar with the drawer closed; the drawer opens with 0 axe violations and every button at least 44 px tall; Flip on a card set closes the drawer and shows the card; the lesson skims to 3 / 12; Workshop, Settings, then "Back to Study lab lessons" returns to 3 / 12; a cold relaunch reopens 3 / 12; Continue reopens the same flashcard session. Then the guide course by touch: Number theory from the drawer, Contents, Q2, Drill Q2 through three questions to Finish, Flip a card set, and Continue back to Number theory, which reopens at Q2 with Q2 on screen and no page scroll. No horizontal overflow. Fixed on the way: Find, "All sets and folders" and Workshop were under 44 px on touch; the walk now fails if any drawer button is. Frames: [`phone-1-launch`](assets/ui-rethink-2026-12-14/phone-1-launch.png), [`phone-2-drawer`](assets/ui-rethink-2026-12-14/phone-2-drawer.png), [`phone-3-flip`](assets/ui-rethink-2026-12-14/phone-3-flip.png), [`phone-5-settings-back`](assets/ui-rethink-2026-12-14/phone-5-settings-back.png), [`phone-6-continue-flip`](assets/ui-rethink-2026-12-14/phone-6-continue-flip.png), [`phone-8-desk-returned`](assets/ui-rethink-2026-12-14/phone-8-desk-returned.png).

Change record (D7), Round 2:

| Change | Old failure reproduced | Shown on the normal route | Adjacent case | Recovery | Negative control |
|---|---|---|---|---|---|
| Desk inside the shelf | F5: guide courses only in a separate `#desk` root (`before-desk-course`) | desk walk, shelf run, 1440 and 390 | Readings from the location bar and back to Q2 | cold relaunch reopens Q2, re-read after 1.2 s | with the three-column grid at every width, the 390 run fails: reading width 210, floor 330 (`work/ui-rethink-negative-r2.log`) |
| Phone drawer | under 760 px the shelf stacked above the page (Round 1, CSS only) | phone walk by touch | guide course leg | relaunch and Continue | tap-target assert caught Find, All sets and Workshop under 44 px before the fix |
| Course jumps above the Desk | first embedded build: no route from the guide to the course's Readings, Cards or Quizzes | desk walk, shelf run | back to Guide at Q2 | n/a | none beyond the walk |

Gates after Round 2, switch off by default: `vitest` 1328 passed, 11 skipped; `npm run proof` exit 0, 58 checks, axe 0 violations; `rehearsal-studio-proof.mjs` PASS; `study-shelf-walk.mjs` PASS. Evidence level for all of Round 2: scripted browser on a production build in headless Chrome.

**Chat audit gap.** The Dec 8 line is in `~/.codex/sessions/2026/12/08` (session 01a254dd, 03:05 CST), not the archive, and is now in USER-VISION. `~/.codex/archived_sessions` holds 88 compressed files, one from December (Dec 5), with no Lumen lines from him. The Dec 8 line points at a file-based, agent-driven learning harness. That is a model question for the data layer, not this shell, so it stays outside this trial.

## Still open

- **F7.** A course without a guide keeps its excess: course tabs, a course picker and browse buttons (`after-8-course-in-shelf`, Cell biology). Guide courses lost them in Round 2, which already overlaps D4.
- Phone is scripted in headless Chrome with touch emulation only, not on a real phone or the installed app.
- Embedded Desk on the phone stacks three bars above the guide. Folding the crumb into the shelf bar would win back about 50 px.
- Installed and native routes, a VoiceOver pass, and his own look-over.
- F6 needs a check on the classic route.

- **State at handoff (Dec 14, 02:40 CST).** Head `e142f73` on `claude/lumen-ui-rethink-1214`, nothing uncommitted outside `.local/`. Not yet checked:
  - DONE (Dec 14 02:50, head `a56ed45`, scripted browser, light machine load): Desk's four walks (`desk`, `desk-wide`, `desk-emt`, `inc`) pass on a fresh build after the `Desk.tsx`, `DeskFrame.tsx` and `LocationBar.tsx` edits. Logs in `.local/coord-1214/walk3-*.log`.
  - DONE: `renderPage` and the location bar now share `courseGuides`/`hasCourseGuide` in `src/StudyGuides.tsx`, covered by `src/course-guides.test.ts`; vitest 1330 pass.
  - The cost on the phone is larger than the table shows. The guide starts at y 224 in the shelf against 64 standalone at 390, and at 121 against 68 at 1440. Four rows sit above it: Shelf bar, save status, location bar, Contents.
  - "Desk's keys still work" is proven for 1 and Enter only. D and Esc are untested.
  - The embedded spot lives in localStorage, so a backup restore does not bring it back.
  - The 196 px and 210 px offsets were measured in a browser. The installed app adds a desktop element under the location bar, so it may scroll under the Desk.
  - ROADMAP's Dec 14 section still describes Round 1.
- The location-bar jumps above the Desk are the agent's own design choice. They overlap D4, so treat them as a proposal.

## Decisions for Weibao

| # | Question | Default if you say yes |
|---|---|---|
| D1 | Direction: study shelf (O1), tabs (O2), atlas (O3), or keep the classic shell with the cut list (O0)? | O1, still behind the switch, for a look-over on your Mac with your real lessons |
| D2 | Bring Desk inside the shelf, so a guide course opens as Desk's outline, page and drill panel with no separate root? | Built as a trial behind the switch (Round 2). If yes, retire the `#desk` root once its proofs run through the shelf. |
| D3 | Is Workshop the right home for Progress and history, and is Today overview worth keeping at all? | Keep both in Workshop until you say otherwise |
| D4 | Trim the inner course page (F7): drop the course picker and browse buttons, and fold Readings, Cards and Quizzes into the shelf? | Proposal only, after D1. The D2 trial already does this for guide courses: no picker or tab row, with Readings, Cards and Quizzes as jumps in the location bar. |
| D5 | Make the shelf the default and retire the classic sidebar | Only after D1 and D2, with the classic proofs moved over |

### December 14 · Codex laptop follow-up

At 1366 × 768 the production walk failed the existing reading width check at 488 px inside the shelf, versus 750 standalone. I narrowed the three side columns only when the embedded Desk is present on laptops. The unchanged task now has 593 px for reading there, 550 at 1280 × 800 and 562 at 1440 × 900. All three synthetic runs completed the drill, returned to Q2, kept it through reload and opened Readings and back. No page overflow. The walk excludes figure iframes from its accessibility scan. The installed profile and phone layout are unchanged. See .local/codex-check/desk-*/result.json. Reproduce with node scripts/verify/study-shelf-desk-walk.mjs 1366 768 after a production build.

### December 14 · Desktop file lessons after an edit

Weibao’s desktop correction supersedes the phone work above. Local changes on top of `d8d0806` keep Classic as the default. The desktop trial still uses `?shell=study`. AI-style edits below are deterministic file edits on a disposable copy. No provider or learner profile was used.

**F1 · A changed answer was invisible.** I opened the course JSON and three Markdown files from `studio/examples/rehearsal/`, explored replacement in Draw two tickets, asked for help and chose 3/6 × 2/5. While that choice was pending, I changed six tickets to nine, including the options and explanations, preserving IDs. The old review reported zero changed keys. It could also open above the viewport. The review now takes focus, names the affected lesson and case and compares the keyed option text. It keeps answers hidden. Accepting the file and reloading still let me finish against six tickets.

**F2 · The restored progress overstated what was checked.** I switched to the edited lesson and chose 3/9 × 2/8 without checking it. A complete backup restored into an empty browser profile used to say 1 of 6 checked. Continue and Today now show the pending choice, 0 of 6 checked and the earlier assisted result. The restored selection was intact. After checking, the review showed one current check without help and one assisted check on the earlier revision. Return to example reopened the model. The count uses the drill’s existing comparison of prompt, options and key. A renamed copy can still count as seen. Rewording with the same ID, options and key conservatively stays seen. Review compares answers for matching question IDs and cannot verify the mathematics or infer every paraphrase.

**F3 · A guide bookmark was device-only.** Complete backup previously returned Q2 to Q1. The shelf now records the item in existing guide progress for that revision and reads compatible legacy bookmarks. In the number-theory guide, Q2 stayed within 1 px after notes, a three-question drill and return at 1366 × 768. A separate restore opened Q2 with its last result. A changed guide revision does not inherit a potentially renumbered item. The saved unit is the question, not a pixel offset. The passage now measures 550, 593, 634 and 730 px at 1280, 1366, 1440 and 1536 respectively. At 1440 it used to measure 562 px. The outline and practice panel still take space.

**Evidence.** After a production build, run `node scripts/verify/desktop-lesson-edit.mjs`. The desktop frames and logs are under `work/desktop-lesson/`, including `after/01-explore.png` through `after/07-return.png`. The guide fixture command is at the top of `scripts/verify/study-shelf-return.mjs`. Its results are in `work/shelf-return/after/result.json`. Unit tests passed 1,333 with 11 skipped. The matched Classic and shelf desktop walk passed before the final review-focus adjustment. The two desktop upgrade and transfer journeys passed on the final build. The mixed-device proof was stopped when scope changed. The staged proof executable passed 30 hidden WKWebView checks including cold reopen and renamed cases (`work/desktop-lesson/native.log`). The complete backup restore and new changed-answer warning were checked in desktop Chrome. The running installation was left alone. No system picker, installed update or human learning outcome was verified.

### December 14 · Comparing the missed problem

The earlier desktop proof accepted 4/25 for an edited nine-ticket problem because the control silently returned to the five-ticket lesson example. The new check first failed on the previous build. See `work/desktop-lesson/compare-before.log` and `compare-before.png`. After the change, the same edited question shows 3/9 × 3/9 = 9/81 for the learner’s choice, then 3/9 × 2/8 = 6/72 for the requested rule. The paired simulation uses the same seed and pair index. The previous response and assistance remain attached to their revision.

The production build and 1,335 unit tests passed, with 11 skipped. Run `node scripts/verify/rehearsal-studio-proof.mjs --desktop-transfer` for the desktop edit, comparison, offline reload and subsequent backup restore. The two comparison frames are in `work/desktop-lesson/transfer/22a-compare-rules.png` and `22b-reopened-comparison.png`. A separate unit test round-trips a backup while comparing. The staged Mac proof passed 34 checks including a six-ticket cold reopen and return to the earlier miss (`work/desktop-lesson/compare-native.log`). This is a local proof build. The installed session stayed open and untouched.
