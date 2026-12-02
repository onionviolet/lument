# Lumen lesson studio

Standalone authoring tools for lessons and illustrated study sheets, served as an MCP server over stdio. It is separate from the Lumen app: it never reads app data (IndexedDB, backups) and writes only under the `--out` directory. The app and the studio share one pure core, `core/study-sheet.ts` (`src/study-sheet.ts` re-exports it).

## Run

Node 22.18+ (runs the TypeScript core directly). Chrome is optional, for PDF.

```text
node studio/server.mjs --out /absolute/output/dir
```

Add that as a stdio command in an MCP host. Optional `--guidance <path>` overrides `docs/TEACHING-GUIDANCE.md`.

## Tools

| Tool | Does |
| --- | --- |
| `teaching_guidance` | Returns the teaching guidance (T1-T5, R1-R12, gates). Read before drafting. |
| `study_sheet_schema` | Describes the `lumen-study-sheet-1` shape and picture kinds. |
| `validate_study_sheet` | Schema errors (block rendering) plus mechanical lint warnings keyed to gates G4-G8. Warnings flag missing structure, not teaching quality. |
| `render_study_sheet` | Writes HTML, and PDF if Chrome exists, to `--out`. |

CLI without MCP: `node studio/cli.mjs studio/examples/counting-demo.sheet.json [out-dir]`.

## Deliver a sheet to a course

Keep the editable `.sheet.json` alongside the rendered HTML or PDF. In Lumen, use **Library → Sources & notes → Study files** to preview the JSON, select a citation, and save it standalone or in a course. Course sheets appear under **Lessons & artifacts → Saved artifacts**.

With the matching desktop build, the course-scoped Lumen MCP can propose the JSON through `queue_study_file`. Place it beneath the configured course root. The learner reviews it in the same preview. Once accepted, `get_study_file_receipt` returns a link pinned to the saved revision. Use a fresh request ID for corrected content and keep the sheet's authoring ID. [Desktop proposal contract](../docs/BACKGROUND-MCP.md#proposing-a-study-file)
