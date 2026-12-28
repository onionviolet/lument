# Lumen project state

Lumen turns material into practice. A learner can read a passage, try a question, check the answer against its source and return later. Quick sets work without a course, an account or AI. The [product brief](ONE-SHOT-PROMPT.md) names the original requirements. The [coverage map](docs/ROADMAP-COVERAGE-2026-12-11.md#roadmap) owns the sequence.

## Authorization

On December 11, 2026, Weibao accepted the defaults for D1 through D5: "For Lumen we can let them work by themselves". [Decision record](docs/ROADMAP-COVERAGE-2026-12-11.md#decisions-for-weibao-ranked)

| Decision | What it covers |
| --- | --- |
| D1 | Land the installed reader-practice source on `main`. Landed December 11 in `d53fac3`. |
| D2 | Build the desk behind `#desk`: course outline, open page and a drill panel. Keep the current shell until the desk covers its routes. The shell itself was rebuilt on December 28 (see "The look"). |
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
| Study board (branch `claude/lumen-board-1227`, not merged) | One canvas holds readings, notes, questions, words, pictures and drafts. Point at words to write a note, hide them as a question or ask an AI app you are signed in to. AI cards wait until you keep them, and each board can turn AI off or limit it to feedback. Kept questions use the same grading and review dates as other questions. Boards travel in backups (envelope version 13) and can be kept in step through a chosen folder. Answers and review dates stay on each computer. | [Page](src/board/Board.tsx), [browser check](scripts/verify/board-proof.mjs), [Mac window check](scripts/verify/board-native-proof.mjs) |

## Checks and open work

Run `npm test`. For a production build use `npm run build`. For the browser flows use `npm run proof`, which includes the build and runs on synthetic data. Keep the learner browser origin at `http://127.0.0.1:5173/`. Use a separate profile for native proofs and keep the proof feature out of learner packages. [Verification guide](docs/AGENT_VERIFICATION.md)

The coverage map's F2 records 1,296 tests passed, 9 skipped, 58/58 EMT browser checks and zero axe violations on `a266338`, before the reader-practice source landed. The Mac Pinyin Return check, a screen-reader pass, learner usability feedback and independent clinical review of EMT content remain open. [Dated evidence](docs/ROADMAP-COVERAGE-2026-12-11.md#where-it-stands)

The full course graph, general artifact workbench, Anki import and scheduling bridge, and voice teach-back remain open. The exam-window default for take-homes, review authority for imported draft keys and the default quiz's blueprint-tag requirement remain owner questions. The [roadmap](ROADMAP.md) keeps the product constraints and proposals.

## The look

On December 28, 2026, Weibao sent pictures of [Onlook](https://github.com/onlook-dev/onlook) and [Gui](https://github.com/brijr/gui): "adapt their looks butr for our goals". He wants "tabs for different pages" and "Everything lives under something else so that its easy to know where the user is?" Lumen now has tabs, a path, a rail and a panel around every page (`src/frame/`), dark first with a light look. [DESIGN.md](DESIGN.md) has the rules and the credits, and [the frame check](scripts/verify/frame-proof.mjs) walks tabs, a study session, the path, keys and fit. On branch `claude/lumen-board-1227`, not merged. The colors and what earns a tab are Claude's proposal until he has tried it. The look before is at the local tag `look-before-1228`. The Study shelf trial in Settings was retired with the old shell.

## The list of December 28

On December 28, 2026, Weibao asked "Other areas for improvement? we can do each?", got a list of seven and answered "work on all of those". He said "Keep it dark, add toggle" about the look the same day. Each part is its own commit on `claude/lumen-board-1227`. How each was done is Claude's proposal until he has tried it.

1. **PDF readings.** New imports keep whole paragraphs, headings and table rows (`src/pdf-layout.ts` from the 1222 branch, `src/pdf-text.ts`). Older imports keep their text, because quotes point into it. A PDF put on a board is kept in the library too, and its card switches between the printed page and its text. Notes, hidden words, pen marks and the Chinese word card work on both. A scan comes onto a board as pictures of its pages. Lumen now carries PDF.js's code tables and picture decoders, so Chinese files and scans that need them can open. Which view a card shows is kept per computer, and a computer without the PDF shows the text. Tables whose columns aren't clear say so and point at the page.
2. **Marking up a reading.** Words picked on a reading page, or on a PDF's original page, get the same box as on a board (`src/PassageBox.tsx`): type a note and press Return, highlight, hide them as a question, or make your own questions. Marks stay on the words, also when a phrase is there twice, because a note now keeps a little text from each side (`before`, `after`, optional, so older backups and older versions still open). "Open on a board" puts the whole reading on a new or existing board with the notes written on it as cards. Those cards are copies, so a later edit in one place doesn't reach the other.
3. **Starting practice.** A set starts with one press, from its page, from Today, from a course and from the list. It uses the mode and options last chosen for that set on this computer (`src/study-mode.ts`), and "Options" is beside the button. A test still shows its options first, because it locks the other tabs. A session you started and never touched is replaced by the next one, so they don't pile up.
4. **Course and progress pages.** A course opens on "Next up": work left open, readings due, cards due, guide misses, then the next class (`src/course-next.ts`). With nothing waiting it offers a reading and a set you haven't touched. Progress opens on "What you've done", day by day (`src/work-done.ts`): only answers you gave, notes and highlights you made, and boards you changed. A session opened and left alone, an AI draft and an unfinished test's score don't show. Quiz numbers stay hidden until there is a quiz.
   Found on the way and fixed: deleting the open course blanked the window; "Open first miss" and links to a cited passage lost their place; Library could open Settings. A page that can't be drawn now says so instead of leaving the window empty (`src/Broken.tsx`).
5. **Making questions and study guides.** Questions start from words you select in the reading. The version menu shows only when a reading has more than one version, by name and date (`src/PassagePicker.tsx`). The form asks for the prompt, the options and the explanation first; hints, picture, calculator and shared case fold away, and exam-coverage advice shows only in questions written for that exam. A guide comes from an ordinary sheet with numbered questions: a PDF, a Word or text file, a reading in the Library or pasted text (`src/guide-from-text.ts`). It says what it found before anything is made, adds no answers of its own, and leaves work marked collected or graded unsolved. There are instructions to copy for any AI, whose answer is pasted back and read first. `.sheet.json` files work as before.
   Found on the way and fixed: on a phone, "Correct" landed under the quiz header after a long answer.
6. **Small fixes.** Open tabs that share a name say what each one is: Course, Reading, Cards. Two of the same kind say which course they belong to. With 400 made-up readings the list of readings opens in about 55 ms instead of 155, and its search answers in about 15 ms instead of 40, because the hover text is worked out once for the list (`peeks` in `src/today.ts`). The "about a second" in the list was the development server, not the built app.
7. **Phone and second computer.** Planned, not built. Proposal (Claude, December 28), waiting for Weibao's yes:
   - *Second computer first.* Only boards travel through the shared folder today. Cards, reviews, notes, readings and courses should go the same way: each computer writes only its own files and reads the others', so nothing gets overwritten. The phone needs this too. It would be tried on a copy of the library before the real one.
   - *What can be tried today, with nothing to build:* pick the same iCloud Drive folder in Lumen on two Macs, change a board on each and see whether both arrive. If that is slow or unreliable, the rest of this plan changes.
   - *Then the phone, as an app made from this same code.* Tauri builds for iPhone, and an iPhone app can keep access to a folder you pick in Files, so it could read the same iCloud Drive folder ([Apple](https://developer.apple.com/documentation/uikit/providing-access-to-directories)). First version: Today, reviews, reading and marking up, and boards to look at. Making things stays on the computer.
   - *What it costs.* A free Apple account installs it from the Mac, but it stops opening after 7 days and has to be installed again ([Expo's comparison](https://expo.dev/blog/apple-developer-program-explained-free-vs-paid)). Apple's paid membership removes that. Paying is Weibao's decision.
   - *Not suggested:* a web page saved to the home screen has to be hosted publicly and can't reach the shared folder, and opening the Mac's Lumen over Wi-Fi works only while the Mac is awake nearby.
   - *Open:* which phone it is, what it is for, whether iCloud Drive is the folder on both, and whether a free account can sign it.

## The board's direction

On December 27, 2026, Weibao asked to "Change lumen to be a onlook style learning tool with their canvas and more". The same day he decided where it opens: "lumen should open at today, since it would be for me". Everything below is a proposal (Claude, December 27) until he has tried it.

- Boards sit on Today as small maps that say what is due, with the one used last first. The rail, the side panel and the command search open them too, each in its own tab.
- A pen for writing on readings and pictures and for sketching on the board. What is drawn on words stays with those words when the text wraps differently.
- The canvas is React Flow (MIT). tldraw needs a license key in production.
- The unmerged redesign on `claude/lumen-whole-app-1222` stays unmerged. The canvas replaces its layout trials, and merging it conflicts in 39 files. Its PDF layout reader came over on December 28 (below).
- Open: a real study session, a second real computer, iPad and phone, a real stylus, Claude and Gemini answering from inside the app, trackpad pinch.
- Before anyone else gets a build that runs Claude Code, Anthropic's [terms for products](https://code.claude.com/docs/en/legal-and-compliance) need a yes from Weibao. They ask for the Commercial Terms and don't allow blocking a sign-in method. Lumen leaves API keys out today so that a key can't run up a bill.
