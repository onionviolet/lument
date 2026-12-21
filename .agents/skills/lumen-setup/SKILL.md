---
name: lumen-setup
description: Set up Lumen on a new machine: install, run the app in the browser or as the desktop app, and connect the Lumen MCP server to Claude Code or Codex. Use when someone asks to install, run or connect Lumen.
---

# Set up Lumen

Work from the repository root. Lumen needs Node 22.18 or newer. Rust is only needed for the desktop app.

1. Install and check: `npm ci`, then `npm test`. Report any failing test instead of skipping it.
2. Run in the browser: `npm run dev`, then open http://127.0.0.1:5173/. The port is strict, so check for an existing server first. Data lives in the browser's IndexedDB on this device.
3. Desktop app (optional): `npm run desktop` for a dev window, or `npm run desktop:package` for a local build. The package is ad-hoc signed, so macOS may warn on first launch.
4. Connect an agent: the MCP server is `node scripts/lumen-mcp.mjs --root /absolute/path/to/linked/lesson/folder [--course-id COURSE_ID]`. Register it as a stdio server in the host (for Claude Code, `claude mcp add lumen -- node /absolute/path/to/lumen/scripts/lumen-mcp.mjs --root ...`). The background queue needs the desktop build; set `LUMEN_LAUNCH_BINARY` to its executable if it is not in the default place. `docs/BACKGROUND-MCP.md` owns the tool contract.
5. Lesson studio (optional): `node studio/server.mjs --out /absolute/output/dir` as a second stdio MCP server for study sheets.

To make a course from the user's own notes next, use the lumen-build-course skill. It needs neither the desktop app nor the MCP server.

Do not import real learner data, enable a paid AI provider or install anything globally without the user's say-so. Finish with what runs, what was verified, and what was skipped.
