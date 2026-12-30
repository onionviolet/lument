# Lumen coverage map and roadmap, December 11, 2026

*Written by Claude, 2026-12-11. D1 to D5 were accepted on Dec 11 (below); the rest stays a proposal until Weibao says yes. As a sequence, it supersedes `ROADMAP.md` (sequence sections), `docs/ROADMAP-PROPOSAL-2026-12-08.md` (branch `claude/roadmap-2026-12-08`) and the untracked planning layer listed under Subtract. `PROJECT.md` still owns current state. Checked against `origin/main` at `a266338`. Method: `project-checkup` in direction mode (`user-vision`, `reimagine` blank slate, `progress-atlas` two-way coverage at agent-skills `741f349`, with subtract, `prototype-to-decision`, `more-to-consider`).*

Goal, his words (Dec 8, question-card answer in claude:06e13e58): "Study systems that other people can possibly use, generally all of these should be good on some level for my resume and learning and more".

## Decisions for Weibao, ranked

**Accepted Dec 11, 2026.** Asked "Accept the recommended defaults for both, Lumen D1 to D5 and Forge CD1 to CD5?" (relayed by coordinator session local_a843fec2), he answered: "For Lumen we can let them work by themselves". D1 to D5 below are accepted with their defaults. The parked items stay parked.

Look at [the before and after sheet](../../assets/desk-proto-2026-12-11/compare-1280.png) first. These five replace the Dec 8 proposal's K1 to K6.

| # | Decision | Default if you say yes | If you pick otherwise |
|---|---|---|---|
| D1 | **Land the app you actually use.** The installed Mac app is the Dec 8 build from about 600 uncommitted lines in the Codex worktree `codex/reader-practice-home` (F1). | Commit that diff on its own branch, run the gates, and you merge it. Then every UI slice starts from what you use. | Each UI slice either drops your installed explore, drill and return flow or collides with it. One `git clean` loses it. |
| D2 | **UI direction: the desk.** Two places (course outline and the open page), and the drill runs in a side panel without leaving the page (F4). | Build it behind `#desk` for the guide course, then Mandarin, then EMT. The old shell stays until the desk matches it, then the cut list applies. | Keep the current shell and apply the Dec 8 cut list only (Today's Continue first, one-click Learn). Cheaper, same structure. |
| D3 | **Let unattended lanes write to Lumen again.** The Dec 11 meta-analysis proposed holding Lumen writes. | Lift the hold for the Now [C] slices only, under its gates: a blind second-model check per slice, judged on a matched before and after pair plus the walk numbers (navigation clicks, spot position), and at most five slices waiting for your look-over. | Lumen moves only when you are in the chat. |
| D4 | **File-first course authoring: Next, not Now.** Your Dec 8 "file based app ... learning harness" ask (F3). | Run the Dec 8 harness test (one Mandarin folder edited by you and an agent) inside the desk, as X5. | Run it now, before the shell. That risks building review UI twice. |
| D5 | **Where planning text lives, given the repo is public.** `onionviolet/lument` is public, and `docs/*` is gitignored as a public-repo guard. This map quotes you verbatim with session ids. | Merge this map as is (the quotes are about the app). Move the 110k-word ledger and the 76 untracked dated docs to a private archive outside the repo, and cut links to them. | Archiving them into `docs/archive/` (the Dec 8 default) publishes private delivery notes. |

Done Dec 11: D5's private copies are in `~/Documents/Lumen-planning-archive/2026-12-11/` (outside any Git repo; the vault was the alternative, rejected because it syncs to GitHub). Originals stay in place until he says to delete them.

Parked, with reopen triggers: headline subject for outsiders (guide plus rehearsal; reopen at X4), the first outside learner and how a stranger installs (reopen when X4 passes), and the length of the exam-window lock (XR6, built Dec 5 without your yes; reopen before your next take-home).

## Where it stands

**F1. The installed app is not main and not Nov 24.** The binary at `work/desktop-packages/Lumen-Tauri/Lumen.app` has SHA-256 `29ea9294…c48`. That equals the bundle in `~/.codex/worktrees/lumen-reader-practice/lumen`, whose 20 uncommitted paths (`App.tsx`, `CourseHome.tsx`, `QuizRunner.tsx`, `style.css`, new `QuestionTypeExplorer.tsx` and `reader-drill.ts`) all predate the Dec 8 03:33 build. This corrects `PROJECT.md` and the meta-analysis F28. Verified by hash and timestamps.

**F2. Tests.** `npm test` on `a266338`: 1,296 passed, 9 skipped (run today). `npm run proof` passed today (EMT quiz 58/58, axe 0 violations), and nine more proofs passed (Coverage map).

**F3. His words versus agent text** (`user-vision` audit, harvested from Claude and Codex transcripts with user turns filtered in code):

| Date, source | His words | Reach |
|---|---|---|
| Dec 4, claude:85577df1 | "Rather than from scratch, reimagine areas that dont quite suit the goals?" | UI; later lines go further |
| Dec 4, claude:85577df1 | "do what fits my goals the best" (answering the D1 to D4 reimagine question) | Delegated yes |
| Dec 2, codex:06d81e6d | "Dont lose sight of main goals, like for Lumen, to be grouds up file based?" | Identity |
| Dec 6, claude:85577df1 | "make it more of a recognition type of learning and include each case and question type?" | Feature |
| Dec 7, codex:c9acc4a1 | "my main way of learning is mostly familiarizing of question types and possibilities and drilling at times" | How he studies |
| Dec 7, codex:c9acc4a1 | "I want to explore the variations first, drill when I feel ready, then come back to the same spot." | Core loop |
| Dec 7, codex:c9acc4a1 | "we can wipe all the prior UI and revbuild from scratchish" | UI, open |
| Dec 7, codex:c9acc4a1 | "make the course pages, reader, and practice screens feel like the same app? Keep the explore → drill → return flow working the way it does now." | In-style pass, his own ask |
| Dec 8, codex:9b2cf86f | "stuck in the same style, how come cannot fully reimagine from grounds up better ui or ui flow?" | UI, open |
| Dec 8, codex:8e5ff2bf | "do we have too much complexity for somehting that doesnt need it? ... The visual style is good but then the UI flow and then some areas UI sucks" | Keep the look, rethink the flow |
| Dec 8, codex:8e5ff2bf | "what needs to be removed to make those vision work" | Subtract |
| Dec 8, codex:9b2cf86f | "more of a file based app with instructions and stuff for ai to drive and create and put in ccontent? kind of like a learning harness app" | Identity |
| Nov 30, claude:f0cb8845 | "For public lument, cant we make it a setupable program ... It should come with skills and stuff I believe" | Distribution |

Corrections to earlier records. The Dec 7 in-style refinement was his request, so "the opposite of his ask" (meta-analysis F28) overstates it; his Dec 8 lines then asked for more. "The visual style is good" means the ground-up ask is about flow and removal, not a new look. The Dec 4 decisions D0 to D4 were delegated, so they are agent picks with his blanket yes. His Dec 4 "Rather than from scratch" and his Dec 7 and Dec 8 "from the ground up" lines conflict; the later lines are the current reach, and the Dec 4 line stays visible. The proposal-era gates (five milestone tests, P1 to P5, K-list defaults) have no source in his words.

**F4. The blank slate and the prototype.** A fresh model given only F3's quotes proposed: the unit of work is a *spot* (an item, line or case); there are two places (the course outline and the open page); the drill runs on the page. Earlier passes kept destinations: Dec 4 added course tabs, Dec 7 kept Home, Practice, Exam and Library, and the Dec 8 audit recommended simplifying the same shell. The three-column layout resembles the Dec 7 concept. The new move is deleting the destinations and never navigating to drill. Built on branch `claude/lumen-desk-proto-2026-12-11` (`fe125ce`), reusing the real `CourseGuide`. Criteria used: navigation steps, where the learner lands after the drill, and whether drill formats fit the panel.

Same task, same synthetic stage 3 fixture: from guide item Q2, drill the questions about it, come back.

| Measure | Incumbent (installed-build source) | Desk prototype |
|---|---|---|
| First screen at 1280×860 | No study content: course hero, tabs, metadata, course picker, policy | Guide, outline with miss dots, and Q1's ways-it-is-asked panel |
| Navigation clicks | 3 out (Quizzes, collection, Start practice) and 1 back (a miss link) | 1 (Drill these 3, or D); finishing returns |
| What gets drilled | 10 random questions from the whole collection | 3: Q2's question and its neighbours' |
| Where you land after | Q2 via Q2's miss link, scrolled to the top (y 0 versus 242 before). With no miss on Q2, there is no link back. | Q2, same position (276 px before and after; 240 px at 390×844) |
| Detour | The collection tile opens Library's "Make questions" authoring page | None |

Captures: [compare sheet](../../assets/desk-proto-2026-12-11/compare-1280.png), and `before-*` and `after-*` at 1280 and 390 in the same folder. Fairness: this guide course is the incumbent's weakest route, since it has no drill-from-item action. On the routes you use (EMT question types, Mandarin starred words), the Dec 8 receipt records one click back to the same position, so there the difference is in place versus away and back, and the desk is untested on them. Limits: browser only on synthetic data; the drill stub runs choice questions and saves nothing; wide formats (category sort, tables, hotspot) in a 380 px panel are untested; the installed Mac route is open. On phone the sheet leaves about 100 px of the spot visible during a drill.

## Coverage map

Top down: what a study system others can use must have, built from his words and checked against local primary sources first (the installed Anki 26.9.3, whose bundled Fluent keys name its features), then official vendor help pages, then the repo's own sourced comparisons. Quizlet's help site refused fetches (403), and Albert's help pages covered few rows, so rows with no source say "his words" or "unverified". Bottom up: lanes split by system read test names first, then ran the project's own headless proofs in Chrome on `a266338` (results listed). Evidence levels: **built** (code), **agent-playable** (a proof run today passed), **judged** (his verdict), **missing**. Rows are ordered by dependency, then by how often a learner meets them.

| System | Detail | Source | Evidence | Gap | Improvement | Slice | Write area | Run |
|---|---|---|---|---|---|---|---|---|
| Foundation | Installed flow in Git | F1 | built, uncommitted elsewhere | One cleanup from loss | Land it first | N1 | the 20 paths in F1 | C, merge W |
| Foundation | Shell model | his Dec 8 flow words | built (5 destinations, course tabs) | Too many places | Desk: outline plus page | N3 | `src/desk/`, `src/main.tsx` | C |
| Find your place | Open on last spot | his Dec 7 "same spot"; unverified in Anki | built (run and section resume, unit tests) | Reopens on a dashboard; no test of reopening the last place | Desk opens on the last spot | N3 | `src/desk/` | C |
| Find your place | Outline with per-item status | his Dec 8 complexity words | built (`course-shell.test.tsx`) | No per-item status anywhere | Miss and right dots per item | N3 | `src/desk/` | C |
| Find your place | Search and jump | Anki browser search (`browsing-find`) | agent-playable (palette proof 22/22) | Two search boxes | One search | X7 | `src/App.tsx`, `src/CommandPalette.tsx` | C |
| Explore | Guide with worked steps | his Dec 4 guide ask | agent-playable (study-guide proof 15/15) | Below the fold; step-by-step reveal unit-tested only | Guide is the page | N3 | `src/desk/` | C |
| Explore | Mandarin hover reader, starred words | his Nov 18 hover asks | agent-playable (reader proof 12/12; hover gloss not in a browser run) | Drill is a separate screen | Starred words drill in the panel | X1 | `src/desk/`, `src/reader-drill.ts` | C |
| Explore | Ways an item is asked | his Dec 6 and Dec 7 words; unverified elsewhere | missing on main (explorer uncommitted, no tests); prototyped | Only for EMT | Panel for every item | N3, X2 | `src/desk/`, `src/QuestionTypeExplorer.tsx` | C |
| Explore | Name the method | his Dec 6 recognition words | built on PR #82 (tests and proof on the branch, not run) | Unmerged | A panel variation | X3 | PR #82 files | C |
| Drill | Question runner, many formats | Anki cloze and image occlusion; his Oct 22 Albert ask | agent-playable (question-formats 8/8, EMT quiz 58/58) | Full page only; category-sort proof needs a server it does not start | Panel runner; wide formats widen it | N3, N4 | `src/desk/` | C |
| Drill | Drill from a spot and return | his Dec 7 core loop; Anki Custom Study is the nearest | missing on main (uncommitted `reader-drill.ts`, no tests); prototyped | 3 out, 1 back | In place, 1 click | N3 | `src/desk/` | C |
| Drill | Due review across courses | Anki FSRS and deck config; RemNote global due queue (help.remnote.com 6022755) | agent-playable (retention proof 2/2) | Cross-course due list not confirmed by name; lives on Today | One due line in the outline | X7 | `src/desk/` | C |
| Drill | Scheduling controls (daily cap, FSRS) | Anki `deck-config-*` keys | built in part; daily cap and FSRS are open owner choices on `mockup/owner-decisions` | Undecided | Decide with the cap mock-up | later | `src/` scheduler | W |
| Exam | Profiles, rehearsal, miss map | his Dec 4 exam ask; Albert diagnostic (ALBERT-PARITY:31, secondhand) | agent-playable (xr6-lock proof 3/3); miss-map link unit-tested only | Lock length unaccepted | Separate full-screen mode | X7 | `src/exam-profile.ts` | C |
| Material in | Files and folders | his Dec 2 file-based words; Anki imports text only | agent-playable (file-first proof 7/7; PDF and DOCX not in that run) | Refile per edit | Folder-first review | X5 | `src/desk/`, MCP intake | C |
| Material in | Agent drafts by MCP | his Dec 8 harness words | built (agent-* unit tests) | Review is a separate page | Drafts appear in the panel | X5 | `src/desk/`, `src/agent-*.ts` | C |
| Material in | Anki deck import | Anki `.apkg` importer; RemNote imports `.apkg` (help.remnote.com 6751471) | missing | Switching cost for Anki users | `.apkg` reader | L3 | `src/imports.ts` | C |
| Material in | Lecture slides | unverified | missing (edge proof rejects `.pptx`) | Most common class file | PPTX text intake | L3 | `src/documents.ts` | C |
| Newcomer | Sample material, first ten minutes | his Dec 8 goal, Nov 30 setup words | agent-playable for sample sets (first-use proof, 9 journeys) | No sample guide course; no timed path | Sample guide course on the desk | X4 | `src/desk/`, `scripts/fixtures/` | C |
| Newcomer | Install for a stranger | Anki ships a packaged app | built from source only (Node and Rust needed) | No download | Unsigned build plus a note | L1 | `src-tauri/`, `README.md` | C |
| Newcomer | Ships with agent skills | his Nov 30 "come with skills" | built (`.claude/skills/lumen-setup` and three more) | Not checked on a fresh install | Bundle with the build | L1 | `.claude/skills/`, `studio/` | C |
| Ownership | Backup, restore, repair | Anki automatic backups and Check Database | built (backup unit tests; file-first proof restores a v9 backup) | Backup prompts on three surfaces; no repair check | One status | X7 | `src/App.tsx` | C |
| Ownership | Export to Anki | Anki `.apkg` export; RemNote exports `.apkg` | built (unit tests) | Never imported into real Anki | One real import | L3 | `src/anki-export.ts` | W |
| Ownership | Where data lives, export all, delete all | Anki data folder (docs.ankiweb.net/files.html); Albert account delete | built ("Clear local data" in Settings; export proof 22/22) | Location not shown | Say where the profile lives | L1 | `src/SettingsPage.tsx` | C |
| Quality | Visual style | his Dec 8 "The visual style is good" | judged | none | Keep tokens | all | `src/style.css` | n/a |
| Quality | Accessibility | contract; Anki has menu accelerators only | agent-playable for axe (0 violations) and one keyboard quiz | No screen-reader pass | One VoiceOver run | L4 | none | W |
| Reach | Phone | unverified | agent-playable in part (export proof and first-use proof at narrow width) | Study, quiz and reader flows untested at phone width; desk sheet tight | Collapse the spot to a chip | N3 | `src/desk/` | C |

Proofs run today, all passing: `npm run proof` (EMT quiz 58/58, axe 0 violations), palette 22/22, study-guide 15/15, reader 12/12, question-formats 8/8, retention 2/2, xr6-lock 3/3, file-first 7/7, export-job 22/22, first-use 9 journeys. Not run: `category-sort-proof` (needs a server it does not start), `guide-question-proof`, the PR #82 proof, every native or Tauri proof.

## Subtract

| Item | Proposal | Survivor or reason | Consumers to update |
|---|---|---|---|
| Today, Practice, Library, Progress as destinations | Merge | Desk page, outline due line, item dots, "Add material", palette | Old `#page=` links redirect; `routes.ts`, sidebar proofs |
| Course tabs Guide, Readings, Cards, Quizzes, More | Merge | Outline sections | `course-shell.test.tsx` |
| Mandatory Learn setup | Cut | Start or Resume on the set, Customize beside it | Learn setup proof |
| Second search, duplicate capture, three backup reminders | Merge | One search, one Add, one backup status | Header and save-bar proofs |
| Collection tile from a course opening "Make questions" | Cut | Opens practice; authoring stays in Library or in place | Course Quizzes tab |
| `ROADMAP.md` sequence sections (M1 to M5, H0 to H6, GL order, Oct 21 hold line) | Merge | This map; keep its product outcome and retained constraints | `AGENTS.md`, `PROJECT.md` links |
| `PROJECT.md` state table (one cell runs about 2,000 words) | Compress | One row per capability with a link | `AGENTS.md` |
| Dec 8 roadmap proposal and its T, K and N codes | Supersede | This map | Vault portfolio links |
| 110k-word ledger (`.worktrees/full-roadmap`) and 76 untracked dated docs in the main checkout | Move out of the repo (D5) | Live findings are carried into rows above | Broken links already |
| Untracked Dec 7 UI direction, Dec 8 UI audit, Dec 8 harness proposal | Archive with them | Carried into F3, F4, the X rows and Subtract | None tracked |

## Roadmap

Each [C] slice can run unattended and ends in a capture or test; [W] needs you. Every [C] slice stops at a commit on its own branch with captures. Since the Dec 11 yes (D3), the supervisor merges a Now [C] slice when it stayed in its write area, its tests and proof pass and the blind check passes, then pushes `main` and adds it to the digest for your look-over.

**Now** (all four merged Dec 11: N1 `d53fac3`, N2 `4a4fc07`, N3 `7a3da05`, N4 `58b9316`; open findings: a guide item's visible answer during its own drill, the phone action bar over wide questions, and the save bar saying "Saved" about 3 s before a restore is readable)
- **N0 [W].** Answer D1 to D5 from the compare sheet. Write area: none.
- **N1 [C] Land the installed flow.** Rests on Dec 7 "Keep the explore → drill → return flow working the way it does now." Outcome: the 20 paths in F1 committed on a branch from `main`. The owning Codex thread (codex:c9acc4a1) should do it; another lane first confirms that thread is idle, so the paths have one writer. Stop when `npm test` and `npm run proof` pass, without edits beyond those paths. Needs D1.
- **N2 [C] An honest front door.** Rests on Dec 11 D4 "only reasonable and meaningful writing". `README.md`, `PROJECT.md` (Authorization, Installed row, compressed table) and `ROADMAP.md` line 3 agree with the code. End check: every link in those files resolves on a clean checkout. Write area: those three files.
- **N3 [C] Desk, stage 1: guide course with saved attempts.** Rests on Dec 7 "explore the variations first, drill when I feel ready, then come back to the same spot" and Dec 8 "how come cannot fully reimagine from grounds up". Move the prototype to `src/desk/`, keep `#desk` opt-in, and have the panel record attempts through the existing assessment functions. End check: the walk script shows one navigation click and Q2 unmoved at 1280×860 and 390×844, an attempt survives reload, `npm test` and `npm run proof` pass, matched captures. Write area: `src/desk/`, one line in `src/main.tsx`. After N1 and D2.
- **N4 [C] Desk, stage 2: wide formats.** Category sort, tables and hotspots widen the panel over the page and shrink back. End check: a walk through one item of each of those formats, with the spot unmoved after return. Write area: `src/desk/`.

**Next**
- **X1 [C] Desk on a Mandarin lesson.** Hover reader in the page; starred words drill in the panel. End check: a native proof-build capture (the reader is desktop-only). Write area: `src/desk/`, `src/reader-drill.ts`.
- **X2 [C] Desk on EMT question types.** The question-type explorer's variations fill the panel. End check: walk on the synthetic EMT fixture. Write area: `src/desk/`, `src/QuestionTypeExplorer.tsx`.
- **X3 [C] Method recognition as a variation.** Fold PR #82's "name the method" drill into the panel. Write area: PR #82's files, `src/desk/`.
- **X4 [C] First ten minutes.** Sample sets exist; add an original sample guide course plus "Add your material", opening on the desk. End check: a scripted first launch to a finished drill under ten minutes, with no vault file. Write area: `src/desk/`, `scripts/fixtures/`.
- **X5 [C] Folder-first authoring test.** The Dec 8 harness experiment as a script: you and an agent edit one Mandarin folder, and drafts appear in the panel. End check: its four steps pass on a disposable profile. Write area: `src/desk/`, MCP intake files. After D4.
- **X6 [W] One look-over.** Open the desk build on your Mac and say whether the direction is right.
- **X7 [C] Apply the cut list.** After the desk matches the old shell, remove the destinations; every old `#page=` link still resolves. Write area: `src/routes.ts`, `src/App.tsx`, `src/Sidebar.tsx`.

Exam rehearsal stays a separate full-screen mode reached from the outline; it needs no new slice until X7.

**Later** (each with its trigger)
- **L1 [C]** Unsigned packaged build with an install note and bundled skills, captured on a clean macOS user. Trigger: X4 passes.
- **L2 [W]** One classmate studies a real course with it, watched. Trigger: L1.
- **L3 [C]** `.apkg` import, and a real Anki import of Lumen's export. Trigger: L2 asks for it.
- **L4 [W]** One VoiceOver and keyboard pass. Trigger: before L2.

The [C] slices I would run first, after your yes: N1, then N2 and N3 in parallel (they share no files), then N4.

## More to consider

1. **ACCOUNT FOR NOW: due review needs a home once Today goes.** Quizlet and Anki users study by schedule. The desk keeps one "Due across courses" line in the outline that drills in the same panel. The blank slate's falsifier applies: if most drills start from that line rather than from a spot, the schedule-first shell was right. Count both locally (no telemetry) from N3 on.
2. **ACCOUNT FOR NOW: wide formats.** Category sort, tables and hotspots do not fit 380 px. N4 must widen the panel over the page for those formats, or drill stops being in place. This is the one result that could reverse D2.
3. **ACT NOW: the installed source sits uncommitted in another agent's worktree** (F1). Any cleanup there loses the build you use. That is why D1 ranks first.

Checkup steps skipped: `reconcile-project` ran as findings only, folded into F3 and Subtract, not as a separate ledger; `reference-scout` was skipped because no gap needed an outside tool (comparables were checked against the installed Anki and official help pages). Not inspected: the installed Mac app itself, `npm run proof`, PR #82's diff, the five other local branches named in the Dec 8 proposal, and the content of the 110k-word ledger.
