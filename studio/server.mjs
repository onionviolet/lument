// Lumen lesson studio MCP server (stdio). Authoring tools only: it never reads
// Lumen's app data. It writes only under the configured output directory.
//   node studio/server.mjs --out /absolute/output/dir [--guidance /path/TEACHING-GUIDANCE.md]
import { readFile, mkdir, realpath } from "node:fs/promises";
import { isAbsolute, join, resolve } from "node:path";
import { McpServer } from "@modelcontextprotocol/server";
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { z } from "zod";
import { renderSheetFiles, validateStudySheet } from "./render.mjs";
import { lintStudySheet } from "./lint.mjs";

const args = process.argv.slice(2);
const opt = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
const outArg = opt("--out");
if (!outArg || !isAbsolute(outArg)) {
  console.error("Usage: node studio/server.mjs --out /absolute/output/dir [--guidance /path/to/TEACHING-GUIDANCE.md]");
  process.exit(2);
}
await mkdir(outArg, { recursive: true });
const outDir = await realpath(outArg);
const guidancePath = resolve(opt("--guidance") ?? join(import.meta.dirname, "../docs/TEACHING-GUIDANCE.md"));

const reply = (value, isError = false) => ({ content: [{ type: "text", text: typeof value === "string" ? value : JSON.stringify(value, null, 2) }], isError });
const sheetInput = z.object({ sheet: z.record(z.string(), z.unknown()).describe("A lumen-study-sheet-1 or lumen-study-sheet-2 document.") }).strict();
const readOnly = { readOnlyHint: true, openWorldHint: false };

const SCHEMA_HELP = {
  schema: "lumen-study-sheet-1",
  sheet: "{ schema, id, title, subtitle?, source:{label,note?}, readFirst?:{title,rows:[{questions,issue,action}]}, styles:[…], questions:[…] }",
  style: "{ id, name, number?, lesson:{ idea, spot, move, why, trap } }  (all five lesson fields required)",
  question: "{ id, style, prompt, steps:[text], teach, flag?, readings?:[{reading,steps,answer}], visual?: Visual|Visual[], sourceId?, noteId? }",
  text: "Plain text with **bold** and *italic* only. HTML is escaped.",
  visualKinds: ["pascal", "lattice", "venn2", "venn3", "sticks", "slots", "bits", "bars", "table", "circle", "chips", "split", "nested", "caption"],
  v2: {
    schema: "lumen-study-sheet-2 (an interactive study guide; same fields as v1 plus the ones below)",
    source: "{ label, note?, file?, author?, posted?: YYYY-MM-DD, retrieved?: YYYY-MM-DD }",
    question: "adds ref?:{label (the source's own number), page?, locator?}, check?: Check, table?: FillTable, patternTable?: PatternTable, modelAnswer?: ModelAnswer, translation?: TranslationBox, collected?: true. Items without ref stay drafts.",
    check: "{kind:'numeric', answer:number, tolerance?, unit?, key} | {kind:'expression', answer:'polynomial in x, integer coefficients', key} | {kind:'text', accepted:[...], key}; key is 'computed' (you worked and checked it) or 'printed' (the source prints it)",
    table: "{ head:[...], rows:[[cell...]], caption?, key } where a cell is text, a number or {ask: answer} for a blank the learner fills",
    patternTable: "{ head:[2 to 8 headings], rows:[[text...]] (1 to 20 rows, one non-empty cell per heading), caption? }. The learner hides a column on screen and recalls it, revealing cells one at a time. It has no key and is never scored; print shows every cell. Uses backup envelope 11.",
    modelAnswer: "{ text (up to 4000 characters), checklist:[1 to 8 required parts, each up to 200 characters] }. For a short answer: the learner writes an answer (kept up to 2000 characters), reveals the model answer, ticks the parts they covered and marks themselves. No key, never auto-graded; print shows the model answer and the parts in the answers section. Cannot be combined with check, table or readings. Uses backup envelope 11.",
    translation: "{ source (text to translate, up to 400 characters), from?, to? (language tags such as zh, en: they mark the text's language), required:[1 to 8 of { label (up to 80 characters), pattern:[1 to 6 literal tokens] }], model? (up to 1000 characters) }. A pattern is tokens that must appear in this order with anything between, so ['把','了'] means 把 … 了. Tokens are plain words, never regular expressions: case, spacing, full-width forms and punctuation are ignored, and a Latin-script token matches whole words only. The learner types a translation and checks the patterns (found or not found per label), reveals the model, and marks themselves. Meaning is never scored; no key. Print shows the patterns and model in the answers section. Cannot be combined with check, table, readings or modelAnswer. Uses backup envelope 11.",
    readings: "two or more readings make the item disputed; give each reading its own check and no question-level check",
    collected: "collected or graded work: ref only, no steps, teach, check, table, patternTable, modelAnswer, translation or readings",
  },
  note: "Call validate_study_sheet for exact limits per visual. Read teaching_guidance before drafting.",
};

void serveStdio(() => {
  const server = new McpServer({ name: "lumen-lesson-studio", version: "0.1.0" });
  server.registerTool("teaching_guidance", {
    description: "Return Lumen's teaching guidance (question-first, fully worked structure T1-T5, requirement-first R1-R12, review gates). Read before drafting a lesson or study sheet.",
    inputSchema: z.object({}).strict(),
    annotations: readOnly,
  }, async () => {
    try { return reply(await readFile(guidancePath, "utf8")); }
    catch { return reply("Couldn’t read the teaching guidance file. Pass --guidance when starting the server.", true); }
  });
  server.registerTool("study_sheet_schema", {
    description: "Describe the study-sheet JSON shape and the available picture kinds.",
    inputSchema: z.object({}).strict(),
    annotations: readOnly,
  }, async () => reply(SCHEMA_HELP));
  server.registerTool("validate_study_sheet", {
    description: "Validate a study sheet and lint it against the teaching guidance. Errors block rendering. Warnings flag missing structure only; they are not a quality verdict.",
    inputSchema: sheetInput,
    annotations: readOnly,
  }, async ({ sheet }) => {
    const errors = validateStudySheet(sheet);
    return reply({ valid: errors.length === 0, errors, warnings: errors.length ? [] : lintStudySheet(sheet) }, errors.length > 0);
  });
  server.registerTool("render_study_sheet", {
    description: "Render a valid study sheet to HTML, and to PDF when Chrome is installed, under the configured output directory.",
    inputSchema: z.object({ sheet: z.record(z.string(), z.unknown()), name: z.string().regex(/^[a-z0-9][a-z0-9-]{0,60}$/i).optional().describe("File stem; defaults to the sheet id.") }).strict(),
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  }, async ({ sheet, name }) => {
    const stem = (name ?? String(sheet.id ?? "")).replace(/[^a-z0-9-]+/gi, "-").slice(0, 60) || "study-sheet";
    const r = renderSheetFiles(sheet, outDir, stem);
    return r.ok ? reply(r) : reply({ valid: false, errors: r.errors }, true);
  });
  return server;
});
