# Lumen

My study workspace: flashcards, practice quizzes, a lesson reader and an MCP bridge so an AI agent can help, all stored on your own machine. **It's been a one-person project until now, so expect rough edges.**

![Lumen's Learn mode on the sample Derivatives set, with the course sidebar on the left](docs/assets/learn.png)

## Huh?

I wanted Quizlet, Albert and a reading app in one place that I own. It should work offline and be useful without an account or an AI. I use it for EMT-Basic practice and my Mandarin course. Everything lives in the browser or the Tauri desktop app. The optional AI studio is off until you turn it on, and nothing an AI writes counts as reviewed until you review it.

It pairs with [itembank](https://github.com/onionviolet/itembank): itembank is where question banks get written and linted, and Lumen is where you study them.

## The fun parts

- **Nineteen question formats**, plus True or false as a preset: image hotspots, matrix, point plotting, polynomial answers, build-list, ordering, and written answers you mark against a rubric after submitting. The quiz runner has an exam mode, a calculator and graph tool, keyboard answers, and a resume that survives a restart.
- **Learn with a mastery meter.** Rounds of seven, and a card only counts as mastered after a correct typed answer.
- **Diagram labels.** Click an image to drop a marker. Each marker becomes a card, so backups and trash just work.
- **A lesson reader with Chinese word cards.** Link a folder of Markdown lessons and Lumen reopens the last one. Hover a word for a gloss, click to pin it. Meanings come from the bundled CC-CEDICT dictionary and the lesson's own notes.
- **An MCP server so an agent can edit your sets.** It queues set changes and question drafts in the background. They arrive as drafts with an unconfirmed key, and you confirm the key against the cited passage. A packaged set of agent-reviewed quiz collections can also be imported straight into practice with `import_question_backup`.
- **A lesson studio** that turns a JSON file into an illustrated, printable worked-review sheet (see `studio/examples/counting-demo.sheet.json`).
- **Backups you can trust.** One `.lumen.zip` for everything, a nudge after a week without one, and automatic daily folder backups in the desktop app that never overwrite anything.
- **Anki export** for any set, with card IDs as GUIDs and the math converted.

## Skills included

Lumen ships agent skills in `.agents/skills/` (Codex and others) and `.claude/skills/` (Claude Code). Open the repo in either tool and ask:

- `lumen-setup`: install it, run it, and connect the MCP server.
- `lumen-import-itembank`: bring itembank banks, lessons and sources in as a restorable backup.
- `lumen-study-sheet`: draft, check and render a worked study sheet.
- `lumen-problem-sets`: write source-grounded problem sets and retrieval cards with honest review status.

## How it grew

- **October 12, 2026.** First commit: study sets, learner-owned data, and the AI-native plan.
- **October 14 to 17.** Source-grounded assessments, PDF and DOCX intake, then schema v2: one record per object, blob media and zip backups, measured up to a 1 GB library.
- **Late October.** The course workspace, category sorting and the EMT quiz runner.
- **November 7.** Course graph, note-first library, the Tauri desktop shell, automatic folder backups and Anki export.
- **November 9 to 18.** The folder reader, the question-format registry, Chinese word cards and one reader zoom across PDFs and lessons.
- **November 22 to 26.** MCP reading intake, background MCP jobs, a cross-platform launcher and an offline cache.

## How?

React 19, TypeScript and Vite. Data lives in IndexedDB, one record per object, with images and original files stored as content-addressed blobs. The desktop app is Tauri 2 around the same build, with its own profile. Browser and desktop don't share data, so moving between them goes through a backup and restore. `ARCHITECTURE.md` has the details.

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

3. Desktop: `npm run desktop` for a dev window, `npm run desktop:package` for a local ad-hoc-signed app.
4. Agent bridge: `node scripts/lumen-mcp.mjs --root /absolute/path/to/lesson-folder`. The tool contract is in `docs/BACKGROUND-MCP.md`. On macOS, `./scripts/lumen link <folder>` and `./scripts/lumen open <file.md>` drive the desktop app.
5. Lesson studio: `node studio/cli.mjs studio/examples/counting-demo.sheet.json out` writes the demo sheet as HTML, plus a PDF if Chrome is installed.

Or open the repo in Claude Code or Codex and ask it to run `lumen-setup`.

## Jank

- Few people have used it besides me. Accessibility is checked with automated scans only, with no screen reader pass yet.
- EMT content is not clinically reviewed. Imported and generated questions are drafts, not facts.
- The desktop app isn't Developer ID signed or notarized, so macOS will warn the first time.
- Some older browser proofs (`browser-proof.mjs`, `edge-proof.mjs`) read the v1 database and hang. Use `npm run proof`.
- Not built yet: the full course graph, the artifact workbench, Anki import, and voice or teach-back.

Agents start with `AGENTS.md`. Project state is in `PROJECT.md`.

## License

MIT, see `LICENSE`. The bundled CC-CEDICT dictionary is CC BY-SA 4.0 (`src/data/CC-CEDICT.md`), and dependency licenses are in `THIRD-PARTY-NOTICES.md`.
