# Lumen

My private study workspace: flashcards, practice quizzes, a lesson reader and a pile of agent plumbing, all stored on my own machine. **It's a one-person project with real data in it, so treat anything that touches a learner profile carefully.**

## Huh?

I wanted Quizlet, Albert and a reading app in one place that I own, works offline and doesn't need an account or an AI to be useful. I use it for EMT-Basic practice and my Mandarin course (CHIN 3101). Everything lives in the browser or the Tauri desktop app. The optional AI studio is off until I turn it on, and nothing it writes counts as reviewed until I review it.

## The fun parts

- **Nineteen question formats**, plus True or false as a preset: image hotspots, matrix, point plotting, polynomial answers, build-list, ordering and written answers I mark against a rubric after submitting. The quiz runner has an exam mode, a calculator and graph tool, keyboard answers and a resume that survives a restart.
- **Learn with a mastery meter.** Rounds of seven, and a card only counts as mastered after a correct typed answer.
- **Diagram labels.** Click an image to drop a marker. Each marker becomes a card, so backups and trash just work.
- **Lesson reader with Chinese word cards.** I link a folder of Markdown lessons and Lumen reopens the last one. Hover a word for a gloss, click to pin it. Pinyin and meanings come from the lesson's own annotations.
- **An MCP server so an agent can edit my sets.** It can queue set changes and question drafts in the background. They arrive as drafts with an unconfirmed key, and I confirm the key against the cited passage.
- **Today launchpad.** It picks up unfinished study and quizzes, and review dates carry across reloads and backups.
- **Backups I can trust.** One `.lumen.zip` for everything, a nudge after a week without one, and automatic daily folder backups on the desktop that never overwrite anything.
- **Anki export** for any set, with card IDs as GUIDs and the math converted.

## How?

React 19, TypeScript and Vite. Data is in IndexedDB (`lumen-learning-v2`), one record per object, with images and original files as content-addressed blobs. The desktop app is Tauri 2 around the same build, with its own separate profile. Browser, Tauri and the old Electron fallback never share data, so moves go through a backup and restore. `ARCHITECTURE.md` has the details.

## Run it

1. Install and build:

   ```sh
   npm ci
   npm run build
   ```

2. Serve it:

   ```sh
   npm run preview
   ```

   Open http://127.0.0.1:5173/ exactly. The port is strict on purpose. `localhost` or another port is a different origin with an empty IndexedDB.

3. For source work, stop preview and run `npm run dev`. Same origin.
4. Desktop: `npm run desktop` for dev, `npm run desktop:package` for a local ad-hoc-signed app. Needs Rust and the platform build tools.
5. Check it: `npm test`, then `npm run build`. `npm run proof` adds the browser flows and an axe scan on a different port, with synthetic data.
6. Agent bridge: `node scripts/lumen-mcp.mjs --root <lesson-folder>`. Setup is in `docs/BACKGROUND-MCP.md`. On macOS, `./scripts/lumen link <folder>` and `./scripts/lumen open <file.md>` drive the desktop app.

## Jank

- Several old proofs (`browser-proof.mjs`, `edge-proof.mjs`) read the v1 database and hang. Use `npm run proof`.
- Nobody but me has used it. Accessibility is automated scans only, with no screen reader pass.
- EMT content is not clinically reviewed. Imported and generated questions are drafts, not facts.
- The desktop app is not Developer ID signed or notarized, and the newest work may not be installed yet. `PROJECT.md` says what is.
- Not built: the full course graph, the artifact workbench, most of the Anki bridge (export only), and voice or teach-back.

Project state is in `PROJECT.md`. Agents should start with `AGENTS.md`, which `CLAUDE.md` imports.

## License

None, all rights reserved. Third-party dependency licenses are in `THIRD-PARTY-NOTICES.md`.
