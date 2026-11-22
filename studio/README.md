# Lumen lesson studio

Standalone authoring tools for lessons and illustrated study sheets, served as an MCP server over stdio. It is separate from the Lumen app: it never reads app data (IndexedDB, backups) and writes only under the `--out` directory. The app and the studio share one pure core, `core/study-sheet.ts` (`src/study-sheet.ts` re-exports it).

## Run

Node 22.18+ (runs the TypeScript core directly). Chrome is optional, for PDF.

```text
node /Users/weiwei/code/lumen/studio/server.mjs --out /absolute/output/dir
```

Add that as a stdio command in an MCP host. Optional `--guidance <path>` overrides `docs/TEACHING-GUIDANCE.md`.

## Tools

| Tool | Does |
| --- | --- |
| `teaching_guidance` | Returns the teaching guidance (T1-T5, R1-R12, gates). Read before drafting. |
| `study_sheet_schema` | Describes the `lumen-study-sheet-1` shape and picture kinds. |
| `validate_study_sheet` | Schema errors (block rendering) plus mechanical lint warnings keyed to gates G4-G8. Warnings flag missing structure, not teaching quality. |
| `render_study_sheet` | Writes HTML, and PDF if Chrome exists, to `--out`. |

CLI without MCP: `node studio/cli.mjs studio/examples/math1400-er2.sheet.json [out-dir]`.

## Not done

Importing a sheet back into Lumen (add to a course's study aids) is not wired. Today the app reads sheets via its AI workspace. A later `add_sheet` tool should go through Lumen's review flow, like the `add_source` gap in `docs/READER-OPTIONS-2026-11-09.md`. The separate [desktop MCP server](../docs/DESKTOP-READER-MCP-2026-11-18.md#mcp-reading-flow) handles sets and reading intake.
