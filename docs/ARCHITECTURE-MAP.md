# Lumen architecture map

A one-page tour for someone who knows basic React and TypeScript. All paths are under `src/`. Facts come from reading the code on the `claude/speed-map` worktree. Lines marked **Inference** are my reading, not something the code states.

## 1. Where data lives

One big object, `Workspace` (`model.ts`), holds everything: sets, cards' reviews, sessions, sources, notes, courses, question runs and more. React keeps it in state. `useWorkspace.ts` owns that state and the save loop. IndexedDB holds the saved copy.

| Type (file) | What it is |
|---|---|
| `Workspace` (`model.ts`) | The whole library. Required arrays: `sets`, `folders`, `reviews`, `sessions`, `sources`, `notes`, `courses`, `evidence`. Newer features are optional fields (`assessmentRuns`, `questionAttempts`, `guides`, `examProfiles`). |
| `SetData` / `Card` (`model.ts`) | A study set and its cards. A card has `id`, `revision`, `term`, `definition`. |
| `Review` (`model.ts`) | Scheduling state for one card revision: `streak`, `interval` (days), `due` (ms). Key is `cardId:revision`. |
| `Session` / `Attempt` (`model.ts`) | One run through cards: the `questions` queue, `index`, and every `attempts` entry with `correct`. |
| `ChoiceItem` (`assessment.ts`) | One question (choice, matching, short answer and more). Graded by its `format`. |
| `AssessmentRun` (`assessment.ts`) | One quiz or test: its items, `responses`, `submitted`, and `mode` (`practice` or `test`). |
| `ChoiceAttempt` (`assessment.ts`) | One checked question answer. Question scheduling replays these. |

**Persistence.** `storage.ts` re-exports `open`, `load`, `save`, `loadOrSeed` from `db.ts`, and also holds `validate` (backup checks), `merge` and `download`.
- `db.ts` opens IndexedDB `lumen-learning-v2` with five stores: `meta`, `blobs`, `objects`, `history`, `reviews`. A table, `KINDS`, maps each `Workspace` field to a store and a key prefix (for example `sets` to `objects` as `set:<id>`).
- `save()` queues saves in a chain. `diff()` compares the last saved workspace with the new one, and only records whose object identity changed are written. That makes saves cheap, and it is why code spreads (`{ ...w, sets: ... }`) rather than mutating.
- The old v1 database (`lumen-learning`) is read once to migrate, then left alone. `db.ts` can fall back to a v1 mode if migration fails.
- **Save path:** a screen calls `mutate`, `record`, `update` or `changeSession` (from `useWorkspace`), which calls `setW`. An effect waits 250 ms, then calls `persist`, which calls `save`. A `beforeunload` guard warns while a save is pending.
- **Save bar:** `App.tsx` renders `div.save-bar` from `status` and `storageError`. Statuses are "Saving…", "Saved on this device" and "Not saved · draft kept in this tab". On error it offers Retry save and a draft download.
- **Undo:** `mutate` keeps one snapshot per burst (1.5 s). `record` and `changeSession` on new attempts clear it, so undo cannot erase learning evidence.
- **Media:** images and originals are not in the workspace. `media.ts` stores a hash ref (`lumen-blob:<sha256>`) in the card and the bytes in the `blobs` store. `storeMedia` and `putBlobs` write blobs. `getBlob` reads them.
- **Backups:** `backup.ts` `exportBackup` writes a store-only ZIP: `manifest.json` (`format: "lumen-backup"`, `version`) plus `media/<hash>` files. `readBackup` restores it and still reads v1 JSON. The envelope `version` runs 2 to 10 and rises only when the data uses newer features (for example 10 for exam profiles). Older builds then refuse the file instead of dropping fields. `auto-backup.ts` schedules a 24-hour backup.
- **Desktop (Tauri):** `tauri-desktop.ts` fills `window.lumenDesktop` with `invoke` calls to Rust (`src-tauri/src/*.rs`): downloads, backup folder, lesson reader, agent requests. Storage is still IndexedDB inside the webview. `prepareDesktopWorkspace()` runs before React and imports an Electron-era transfer backup once. The service worker registers only when `window.lumenDesktop` is absent (`main.tsx`).

## 2. How a study session flows

Card path, with file:function names:

1. **Pick.** Today (`TodayPage.tsx`, default export `Today`) lists due work from `todayOf` (`today.ts`). "Review due cards" calls `review`, which is `startReview` in `App.tsx`. Practice goes through `StudySetup.tsx`, which calls `start` (**Inference:** from `SetPage`).
2. **Build.** `startReview` calls `dueReviewSession` (`study-mode.ts`), which calls `createSession` (`engine.ts`). `createSession` runs `filtered` (due, starred, missed filters), shuffles or sorts, and maps cards through `makeQuestion` into a `Session`.
3. **Store.** `start` in `App.tsx` does `mutate({ ...w, sessions: [...w.sessions, s] })`, then `resumeStudy` sets the `session` id and `go("study")`.
4. **Render and grade.** `Study.tsx` shows the current `Question`. Its `record` calls `attempt` (`engine.ts`), which calls `grade`: it normalizes both sides with `normalize` and compares them to the answer and `alternatives`. Test mode grades all at once in `submitTest`.
5. **Schedule and save.** `record` calls `change`, which is `changeSession` in `useWorkspace.ts`. That calls `withSession` (`engine.ts`), then `applyAttempts`, then `schedule(previous, attempt)`. The new `Review` lands in `w.reviews`, and the debounced save writes it.

Note: `formats.ts` does not check card answers. It holds `FORMATS`, a spec per question format, used by quiz items (see below).

```mermaid
flowchart TD
  A[TodayPage / SetPage] -->|startReview / start| B[App.tsx start]
  B --> C[engine.createSession]
  C --> D[Session saved in w.sessions]
  D --> E[Study.tsx record]
  E --> F[engine.attempt + grade]
  F --> G[useWorkspace.changeSession]
  G --> H[engine.withSession / applyAttempts]
  H --> I[engine.schedule updates Review]
  I --> J[debounced persist, db.save]
```

Question quiz path:
1. `QuizHub.tsx` (or `QuizStarts.tsx`) picks items. Due items come from `buildDueQuestions` (`weak-spots.ts`).
2. `startRun` (`assessment.ts`) adds an `AssessmentRun` to `w.assessmentRuns`. It throws if a test is already open (`activeTest`).
3. `QuizRunner.tsx` renders it. `answerRun` stores a response (and calls `gradeChoice`, which uses `FORMATS[q.format].grade`).
4. Practice mode: `check()` calls `checkPractice`, which appends a `ChoiceAttempt` to `questionAttempts`. Test mode: `submit()` calls `submitRun`, which grades every item at once. Written short answers wait for `markTestRubric`.
5. Per-question history is indexed by `quiz-history.ts` (`practiceRecord`, `indexedQuestionReview`).

## 3. Where the scheduler sits

`schedule()` in `engine.ts` is the only place card due dates change. Rules:
- Self-rated flashcard (`correct === null`): count "known", push `due` out at least 1 day.
- Correct and not early: `streak` 1 gives 1 day, streak 2 gives 3 days, then `interval * 2`, capped at 180.
- Wrong: `streak` 0, `interval` 0, due in 10 minutes.
- Correct before the card is due: counts as practice. `correct` goes up, `interval` and `due` stay.

Who reads due dates:
- **Today:** `todayOf` (`today.ts`) uses `activeReviewRows` (`engine.ts`) and `due <= now`. It also reads `scheduledQuestions` for questions.
- **Progress** (`ActivityPage.tsx`, page id `stats`): "Coming up" uses `dueForecast` (`due-forecast.ts`) over `w.reviews`. The retention table uses `retentionTable` (`retention.ts`), which is derived from attempts, not from `due`. It stores nothing.
- `filtered` in `engine.ts` handles the "due" filter for sessions.

Questions use a separate path. `weak-spots.ts` `scheduledQuestions` asks `quiz-history.ts` `indexedQuestionReview` for each question, and Today and QuizHub both read it. The review is replayed from `ChoiceAttempt` history by `questionReviewFromHistory` (`assessment.ts`). `questionReview` is the unindexed version of the same replay. A question's state is not stored as a `Review`. Fact: that replay calls the same `schedule()`, so the interval rules match. A correct answer that used a hint or reveal is passed as self-rated (`correct: null`), so it does not build a streak.

## 4. How the app shell is wired

- `main.tsx`: runs `prepareDesktopWorkspace()`, then renders `<App />` in `React.StrictMode`. If the transfer fails, it shows "Workspace transfer paused" instead.
- `App.tsx` (about 1,900 lines) is the hub. `useWorkspace` supplies `w` and the mutators. `useState<Page>("home")` holds the current page, with ids and extra ids (`selected` set, `sessionId`, `runId`, `courseId`) beside it.
- `Page` is a union in `model.ts`: `home`, `decks`, `sets`, `set`, `editor`, `setup`, `study`, `sources`, `reader`, `courses`, `settings`, `stats`, `ai`, `questions`, `quiz`, `guides`, `trash`.
- `go(p)` blocks navigation during an active test or locked set test, then changes page. Which page shows is chosen in one place: `renderPage()` in `App.tsx`, a `switch (page)` with one case per page id. A case whose data is missing (`set` without a set, `study` without a session, `reader` outside the desktop app) falls out of the switch to the "This item is no longer available" screen. The six biggest bodies (home, sources, courses, quiz, ai, stats) are small components in `AppPages.tsx` (`HomePage`, `SourcesPage`, `CoursesPage`, `QuizPage`, `AIPage`, `StatsPage`). They hold no state: App passes each one exactly the state, setters and handlers it uses, under the same names. The other cases stay inline in `renderPage()`. Page components load lazily (`preloadPage`).
- `routes.ts` is one table (`routes`) of labels, `courseScoped` and `duringTest` per page. `verbs` groups them into places on the rail: Today (`home`), Practice (`sets`, `quiz`), Library (`sources`, `reader`, `questions`, `guides`) and Progress (`stats`). `frame/Rail.tsx` renders them, with Courses and Boards beside them. `routes.ts` also builds and parses URL hashes like `#page=sources&course=c1`.
- `src/frame/` is everything around the page. `tabs.ts` holds the list of tabs as plain data (`arrive`, `close`, `move`, `prune`) and keeps it in this device's `localStorage`, outside the library. `App.tsx` turns every move, however it was made, into a tab in one effect. `places.ts` says what a place is called, which course it belongs to and what is above it. `scroll.ts` puts a tab back to where it was read, and `look.ts` holds dark or light. `TabStrip`, `Rail`, `SidePanel` and `PathBar` only draw.

## 5. How the study board fits in

`src/board/` is a page like the others (`"board"` in `Page`), at `#board&id=…`. Lumen opens at Today. The tiles there (`Tiles.tsx`), the rail, the side panel and the command search all lead to a board, and each board has its own tab. The board puts its undo, AI and options buttons into the path line through `#bar-end`.

- **Data.** `model.ts`: a `Board` has cards, and every field of a card has its own time stamp. `changeCards` writes, `takeBackStep` undoes one step, `mergeBoards` joins two copies. The later stamp wins for each field.
- **One owner.** The board owns its questions and words. After every change `put` (`Board.tsx`) writes them again as a normal question collection (`questions.ts`) and word set (`words.ts`), so undo and edits from another computer reach practice without extra code.
- **Pointing.** `dom.ts` turns a selection or the pointer into a place in a card's text. `anchor.ts` keeps the place as the words plus a little on each side, so it survives edits nearby. `Threads.tsx` draws the marks and lines.
- **The pen.** Every line is a card of kind `ink` that belongs to the card it was drawn on, so undo, backups and other computers treat it like the rest (`withInk` in `model.ts`). Lines on empty board belong to a `sketch` card. `Ink.tsx` ties a line to the nearest words or to the picture and measures them again when the card changes size. `strokes.ts` holds the plain geometry.
- **AI.** `agents.ts` builds the two texts that are sent and checks what comes back. A question whose quote isn't in the text is dropped. `src-tauri/src/agents.rs` runs the learner's own signed-in app with its tools off, in an empty folder.
- **Other computers.** `sync.ts` writes one file for each device and reads the others'. When both wrote in one note or draft apart from each other, `join` keeps both texts.
- **Pictures.** `src-tauri/src/ocr.rs` finds the words with macOS Vision, on the Mac itself.

## 6. Start reading here

1. `model.ts`: every type, `Workspace` first. Everything else is a function over these.
2. `engine.ts`: `createSession`, `grade`, `schedule`, `withSession`. It is small and pure, so it reads well.
3. `useWorkspace.ts`: how state, debounced save and undo fit together in about 170 lines.
4. `db.ts`: the `KINDS` table, `diff` and `save`. It explains why code never mutates the workspace.
5. `routes.ts` then `renderPage()` in `App.tsx` (one switch on the page id), then `AppPages.tsx` for the bigger pages: how a page id turns into a screen.
6. `Study.tsx`: `record` and `submitTest` show the grade, change and save loop. Then `assessment.ts` (`startRun`, `checkPractice`, `submitRun`) for the quiz side.

Open questions: I did not trace `QuizStarts.tsx` fully, `StudyGuides` or exam-profile flows, or the Rust side beyond command names.
