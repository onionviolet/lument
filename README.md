# Lumen

I wanted Quizlet, Albert, and a reading app in one place that I could keep on my own computer. Lumen is what I use for flashcards, practice quizzes, and reading for my Mandarin class. It works offline, and I can study without an account or an AI running.

For EMT practice, I wanted to sort answers into categories and see why I’d put something in the wrong place. So Lumen has a quiz format for that. I can get feedback as I go or wait until I finish the whole set. When a question has a source, I can go back and read the passage for myself.

Coding agents wrote much of Lumen. I decided what I wanted the app to do as I used it to study. One rule I wanted was for AI-written questions to come in as drafts, with an answer key I could check against the source before using them in a quiz.

I write and check question banks in [itembank](https://github.com/onionviolet/itembank), then use them to study in Lumen. If you want to try it, start with [Run it](#run-it). The screenshots use sample data.

![A Lumen practice question with shapes placed in two categories and one shape left to sort](docs/assets/category-sort.png)

Lumen is a one-person project. Run it from source in your browser or as a Tauri desktop app. There’s no hosted version or sync.

## The fun parts

### Study sets

Flashcards, Learn, Test, Write, Spell and Match over the same cards. Learn has a mastery meter: rounds of seven, and a card only counts as mastered after a correct typed answer.

![Learn mode on the sample Derivatives set: a prompt card asking for the derivative of x squared, under a progress bar reading 4 not seen of 4 cards](docs/assets/learn.png)

- **Diagram labels.** Click an image to drop a marker. Each marker becomes a card, so backups and trash just work.
- **Anki export** for your own sets, with card IDs as GUIDs and the math converted.

### Practice quizzes

**Nineteen question formats**, plus True or false as a preset: image hotspots, matrix, point plotting, polynomial answers, build-list, ordering, and written answers you mark against a rubric after submitting. The quiz runner has an exam mode, a calculator and graph tool, keyboard answers, and a resume that survives a restart.

![A test in progress: question 2 of 4 about the derivative of a constant, with one of four choices selected and buttons to star, flag, highlight and cross out](docs/assets/quiz-question.png)

After you submit, the review shows what you picked, the right answer, an explanation, a reason for each choice and a link back to the source.

![Answer review for a missed slope question, showing the submitted answer 6, the correct answer 12, the explanation, a rationale for every choice and a note box](docs/assets/quiz-review.png)

### Lesson reader (desktop app)

Link a folder of Markdown lessons and Lumen reopens the last one. Hover a Chinese word for a gloss, click to pin it. Meanings come from the lesson's own notes and the bundled CC-CEDICT dictionary.

![The lesson reader on a made-up greetings lesson, with a pinned word card for 学习 showing pinyin, the lesson note, the dictionary meaning, and Listen and Star buttons](docs/assets/lesson-reader.png)

### Lesson studio

It turns a JSON file into an illustrated, printable worked-review sheet. This one comes from `studio/examples/counting-demo.sheet.json`.

![Part of a rendered study sheet: a short lesson on combinations, then a pizza toppings question worked step by step beside Pascal's triangle with 35 highlighted](docs/assets/study-sheet.png)

### The rest

- **An MCP server so an agent can edit your sets.** It queues set changes and question drafts in the background for the desktop app. Drafts arrive with an unconfirmed key, and you confirm the key against the cited passage. A packaged set of agent-reviewed quiz collections can also be imported straight into practice with `import_question_backup`.
- **Backups you can trust.** One `.lumen.zip` for everything, a nudge after a week without one, and automatic daily folder backups in the desktop app that never overwrite anything.
- **Dark mode**, because 1 a.m. happens.

![The Study sets page in dark mode, listing the sample sets as cards](docs/assets/dark-mode.png)

## Run it

You need Node 22.18 or newer. The desktop app also needs Rust.

1. Install and check:

   ```sh
   git clone https://github.com/onionviolet/lument.git lumen
   cd lumen
   npm ci
   npm test
   ```

2. Run it in the browser:

   ```sh
   npm run dev
   ```

   Open http://127.0.0.1:5173/ exactly. The port is strict on purpose, because `localhost` or another port is a different origin with an empty database. The sample courses load on first run.

3. Or run the desktop app. This opens a dev window:

   ```sh
   npm run desktop
   ```

   This builds a local ad-hoc-signed app:

   ```sh
   npm run desktop:package
   ```

Or open the repo in Claude Code or Codex and ask it to run `lumen-setup`.

## How to use it

### 1. Make a set

Press **Create set**, give it a title and type your cards. **Import** takes two pasted columns, CSV or TSV. Math between dollar signs and Markdown both render. It saves as you go.

### 2. Study it

Open the set and pick a mode. Start with Flashcards if the material is new, then Learn. Cards come back on **Today** when their next review is due.

### 3. Take a quiz

Quizzes run on question collections, which are separate from study sets, and the samples don't ship with any.

1. Under **Practice → Question collections**, write questions from a passage in one of your sources, or open **Import questions and reviewed collections** for a draft `.json` or an itembank `.md` bank.
2. Check each draft's key against its passage, mark it reviewed and save the collection. Drafts never run.
3. Under **Practice → Practice quizzes**, choose your questions. **After each answer (practice)** gives feedback as you go. **After submission (test)** holds it until the end.

### 4. Link a lesson folder

Desktop app only. Go to **Library → Lesson reader**, press **Link lesson folder** and pick a folder of Markdown files. For a hand-written gloss, wrap a word like this:

```text
{{学习|xuéxí|to study}}
```

### 5. Back up and restore

Go to **Settings & backup** and press **Download complete backup**. To restore, use **Open backup for validation** on the same page, check the summary, then press **Restore validated backup**. Imports refuse overlapping IDs instead of replacing your work, so use an empty profile for an exact restore. In the desktop app you can also pick a folder for daily automatic backups.

Browser and desktop don't share data. A backup is how you move between them.

### 6. Bring an agent (optional)

The app works fine without this. The MCP server talks over stdio, so register this command in your MCP host with absolute paths. `--root` is the folder you linked in the Lesson reader:

```sh
node /absolute/path/to/lumen/scripts/lumen-mcp.mjs --root /absolute/path/to/lesson-folder
```

Add `--course-id COURSE_ID` to work inside one course. Changes go to the desktop app, not a browser tab. The background queue and its tools are described in [docs/BACKGROUND-MCP.md](docs/BACKGROUND-MCP.md). On macOS, `./scripts/lumen link <folder>` and `./scripts/lumen open <file.md>` drive the desktop app from a terminal.

To render the demo study sheet as HTML, plus a PDF if Chrome is installed, into `work/study-sheets/`:

```sh
node studio/cli.mjs studio/examples/counting-demo.sheet.json
```

The studio also runs as its own MCP server, see [studio/README.md](studio/README.md).

## Skills included

Lumen ships agent skills in `.agents/skills/` (Codex and others) and `.claude/skills/` (Claude Code). Open the repo in either tool and ask:

- `lumen-setup`: install it, run it, and connect the MCP server.
- `lumen-import-itembank`: bring itembank banks, lessons and sources in as a restorable backup.
- `lumen-study-sheet`: draft, check and render a worked study sheet.
- `lumen-problem-sets`: write source-grounded problem sets and retrieval cards with honest review status.

## Planned

Interactive study guides and Exam Rehearsal are designed but not built: [the plan](docs/STUDY-GUIDES-AND-EXAM-REHEARSAL.md).

## How it grew

- **October 12, 2026.** First commit: study sets, learner-owned data, and the AI-native plan.
- **October 14 to 17.** Source-grounded assessments, PDF and DOCX intake, then schema v2: one record per object, blob media and zip backups, measured up to a 1 GB library.
- **Late October.** The course workspace, category sorting and the EMT quiz runner.
- **November 7.** Course graph, note-first library, the Tauri desktop shell, automatic folder backups and Anki export.
- **November 9 to 18.** The folder reader, the question-format registry, Chinese word cards and one reader zoom across PDFs and lessons.
- **November 22 to 26.** MCP reading intake, background MCP jobs, a cross-platform launcher and an offline cache.

## How?

React 19, TypeScript and Vite. Data lives in IndexedDB, one record per object, with images and original files stored as content-addressed blobs. The desktop app is Tauri 2 around the same build, with its own profile. `ARCHITECTURE.md` has the details.

## Jank

- Few people have used it besides me. Accessibility is checked with automated scans only, with no screen reader pass yet.
- EMT content is not clinically reviewed. Imported and generated questions are drafts, not facts.
- The desktop app isn't Developer ID signed or notarized, so macOS will warn the first time.
- Some older browser proofs (`browser-proof.mjs`, `edge-proof.mjs`) read the v1 database and hang. Use `npm run proof`, which needs Chrome.
- Not built yet: the full course graph, the artifact workbench, Anki import, and voice or teach-back.

Agents start with `AGENTS.md`. Project state is in `PROJECT.md`.

## License

MIT, see `LICENSE`. The bundled CC-CEDICT dictionary is CC BY-SA 4.0 (`src/data/CC-CEDICT.md`), and dependency licenses are in `THIRD-PARTY-NOTICES.md`.
