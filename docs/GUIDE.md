# Lumen guide

The longer version: every way to study, backups, connecting an agent and current limits.

I wanted Quizlet, Albert, and a reading app in one place that I could keep on my own computer. Lumen is what I use for flashcards, practice quizzes, and reading for my Mandarin class. It works offline, and I can study without an account or an AI running.

For EMT practice, I wanted to sort answers into categories and see why I’d put something in the wrong place. So Lumen has a quiz format for that. I can get feedback as I go or wait until I finish the whole set. When a question has a source, I can go back and read the passage for myself.

Coding agents wrote much of Lumen. I decided what I wanted the app to do as I used it to study. One rule I wanted was for AI-written questions to come in as drafts, with an answer key I could check against the source before using them in a quiz.

I write and check question banks in [itembank](https://github.com/onionviolet/itembank), then use them to study in Lumen. If you want to try it, start with [Run it](#run-it). The screenshots use sample data.

![A Lumen practice question with shapes placed in two categories and one shape left to sort](assets/category-sort.png)

Lumen is a one-person project. Run it from source in your browser or as a Tauri desktop app. There’s no hosted version or sync.

## Run it

Use Node 22.18 or a supported newer LTS release and npm. Desktop builds also need Rust and the native build tools for your platform.

```sh
git clone https://github.com/onionviolet/lument.git lumen
cd lumen
npm ci
npm test
npm run dev
```

Open http://127.0.0.1:5173/ exactly. Lumen keeps study data in IndexedDB, so a different hostname or port opens a different workspace. A new workspace includes sample courses and card sets. For offline browser use, run `npm run build`, then `npm run preview` on the same port with the dev server stopped. Open it once so the production service worker can cache the app.

For the Tauri app, run `npm run desktop` for a dev window or `npm run desktop:package` for a local package. The Mac package is ad-hoc signed. Browser and desktop keep separate profiles. You can move your study material between them with a backup.

## How to use it

### Make a set and study it

Under **Practice → Cards**, press **Create set**. Type the cards or use **Import** to preview two pasted columns, CSV or TSV. A set supports Flashcards, Learn, Test, Write, Spell and Match. Learn works in rounds of seven and counts a card as mastered after a typed answer marked correct. **Today** shows due review.

![Learn mode on the sample Derivatives set: a prompt card asking for the derivative of x squared, under a progress bar reading 4 not seen of 4 cards](assets/learn.png)

In the editor, place markers on an image to make diagram-label cards. Anki text export uses the card IDs and converts math delimiters. It skips image cards and cards missing a front or back.

### Take a quiz

1. In **Library → Make questions**, write a collection from a source passage, or open **Import questions and reviewed collections** for a draft JSON file or an itembank Markdown bank.
2. Check the key against the passage and save a reviewed collection. The quiz runner draws from eligible questions.
3. In **Practice → Questions**, choose a practice start. Open **Customize** to pick the course, topic, format, length and whether feedback appears after each answer or after submission.

![A test in progress: question 2 of 4 about the derivative of a constant, with one of four choices selected and buttons to star, flag, highlight and cross out](assets/quiz-question.png)

The runner supports 19 formats, including category sorting, hotspots, matrices and written answers you mark against a rubric. You can resume unfinished quizzes. Answer review shows your response and the key, with explanations, choice rationales and source links when supplied.

![Answer review for a missed slope question, showing the submitted answer 6, the correct answer 12, the explanation, a rationale for every choice and a note box](assets/quiz-review.png)

### Explore a question type or practice starred words

In a course's **Quizzes** tab, **Explore question types** lets you compare examples of a format before trying it. When matching questions are available, choose **Practice this type**. **Back to examples** returns you to the variation you were exploring.

In the desktop app, open **Library → Lesson reader**, choose **Link lesson folder** and pick a folder of Markdown lessons. Hover a Chinese word for a gloss or click to pin it. Word cards use the lesson's notes and the bundled CC-CEDICT dictionary. For a hand-written gloss, use `{{学习|xuéxí|to study}}`. Star words in the lesson, choose **Practice starred words** and return to your place in the text.

![The lesson reader on a made-up greetings lesson, with a pinned word card for 学习 showing pinyin, the lesson note, the dictionary meaning, and Listen and Star buttons](assets/lesson-reader.png)

### Use a study guide or rehearse an exam

Under **Library → Study guides**, import a `.sheet.json` guide on its own or with a course. Reveal worked steps, try checks and revisit attempts. To rehearse, choose a course exam profile you created in **Practice → Questions**. Preview the parts that have matching reviewed questions, then start. Feedback comes after submission. When a missed question has a guide link, open it to revisit the item.

The standalone lesson studio renders printable worked sheets. To produce the sample below as HTML, and as PDF when Chrome is available, run:

```sh
node studio/cli.mjs studio/examples/counting-demo.sheet.json
```

![Part of a rendered study sheet: a short lesson on combinations, then a pizza toppings question worked step by step beside Pascal's triangle with 35 highlighted](assets/study-sheet.png)

### Back up and restore

In **Settings & backup**, choose **Download complete backup**. To import a `.lumen.zip`, select **Open backup for validation**, check the summary and choose **Restore validated backup**. Conflicting IDs are refused instead of replacing your work, so restore into an empty profile for an exact copy. Preferences and AI settings transfer only if selected. Desktop can also write a new backup to a chosen folder at most once a day while the app is open.

### Bring an agent (optional)

Register the MCP server in your agent's host with absolute paths. Use the folder you linked in the desktop reader. Add `--course-id COURSE_ID` to work in one course.

```sh
node /absolute/path/to/lumen/scripts/lumen-mcp.mjs --root /absolute/path/to/lesson-folder
```

With a matching desktop build, an agent can queue set changes, propose study files and submit question drafts. Draft keys need review. A separate tool, `import_question_backup`, accepts packaged collections when each question has a matching agent source-review record. [Desktop MCP tools](BACKGROUND-MCP.md) · [Lesson studio and its MCP server](../studio/README.md)

On macOS, `./scripts/lumen link <folder>` and `./scripts/lumen open <file.md>` open material in the desktop app.

To turn a syllabus or a folder of notes into a course, ask your agent to use the `lumen-build-course` skill. It writes a study guide, linked questions and cards, checks them, and packs one file for **Settings & backup**. It works with the browser app and needs no MCP server. Questions that only an AI has checked are labelled **AI-checked**. [Question format](QUESTION-FORMAT.md) · [Example course](../studio/examples/courses/counting-basics/)

The bundled skills for Codex and Claude Code are `lumen-build-course`, `lumen-setup`, `lumen-import-itembank`, `lumen-study-sheet` and `lumen-problem-sets`. [Skill instructions](../.agents/skills/)

## Limits and project notes

EMT material still needs independent clinical review. Accessibility checks include automated scans and a keyboard quiz run. A screen-reader pass remains open. [Project state](../PROJECT.md) · [Roadmap](../ROADMAP.md) · [Architecture](../ARCHITECTURE.md) · [Agent instructions](../AGENTS.md)

## License

Lumen uses the [MIT license](../LICENSE). CC-CEDICT uses [CC BY-SA 4.0](../src/data/CC-CEDICT.md). Other dependency licenses are in the [third-party notices](../THIRD-PARTY-NOTICES.md).

## Offline lesson and Markdown copies

Open Library, Sources & notes, then **Try a short offline lesson**. Save the study file, try both predictions and revisit Today after the next local midnight. The original answer travels with its lesson revision. In a Mandarin passage, hover or focus a word for help. Select it and choose **Review this sentence tomorrow** to practice with the word hidden.

For Obsidian, use **Browse a study folder**, choose the vault root, and preview individual Markdown notes. Save each note you want in the same course. Links and backlinks use saved copies. A missing or ambiguous title stays unresolved. Edit a copy, save a new revision or cancel. **Export Markdown copy** proposes a new filename. Compare it with the original before replacing anything in your editor. Reimport from the same folder to review the change. Renamed paths are separate notes. Attachments, live vault writes and automatic folder sync are outside this route.

Keep a complete library backup for answers, practice and revision history. Markdown export contains the authored text alone. A delayed answer is hidden during study, but the original file includes it.

## Local Mac trial

On a clean checkout on macOS, install locked dependencies and run `node scripts/package-trial.mjs`. Keep the disk image and adjacent receipt together. The trial uses a separate Tauri identity and no Markdown associations. It does not migrate the regular app's library. The Electron script builds a different app. Before sharing a build, compare the receipt to the tested image, check a fresh offline install and a previous trial profile, interrupt an update and recover from a complete backup. Record actual next-day use and learner acceptance separately. No release runs from this command.

### Repeat the Mac recovery check

Use **Actions → Mac study and recovery → Run workflow** or run `bash scripts/check.sh --mac` on a Mac with the Node and Rust versions from `.github/workflows/mac-study.yml`. A full Git history is needed. Both builds use committed code and synthetic libraries. The first build comes from `d789c16` and the second from the selected commit. The check runs the hidden Tauri webview through a missed question, its source, revisions, cold restarts, upgrade, backup restore and rollback. It keeps its files under `.local/tmp`. No step distributes a build. The proof app uses a separate identifier, so check the actual disk image and first launch separately.
