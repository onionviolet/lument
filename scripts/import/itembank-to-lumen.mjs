#!/usr/bin/env node
// Read-only importer: Itembank course folders -> one Lumen v1 JSON backup.
//
//   node scripts/import/itembank-to-lumen.mjs --out work/itembank.json <dir>...
//
// Each <dir> is an Itembank course folder, or a folder of them (children whose
// names start with "_" or "." are skipped). Inputs are only read. The backup is
// written only to a Git-ignored path and only after Lumen's own validate()
// accepts it. A JSON report of imported and skipped content goes next to it.
//
// Mapping:
// - mc and multi bank items -> single-choice and multiple-response questions,
//   one question collection per bank file. Other item types are skipped.
// - Each question cites the lesson section named by its [LESSON-REF:] when that
//   section exists verbatim; otherwise it cites its own line in the bank's
//   citation record (a source listing every item's Itembank ID, [SRC:] and
//   objective, with the bank's original path as its location). Question IDs are
//   "itembank-<Itembank ID>", so restoring the same import twice is refused.
// - Lessons (LESSON-SRC files or a bank's inline "## LESSON") and captured
//   source text (_sources/*.md, sources/*.md) -> Markdown sources.
// - course-graph.md -> an "AI draft" note per course (Lumen courses need card
//   sets and activities that Itembank does not have; see SCHEMA-V2 V4).
// - _notes/notes.md.json learner notes -> learner notes.
// - Attempts, evidence, journals and glossary terms are counted, not imported.
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const LETTERS = "ABCDEFGH".split("");
const MARKERS = [
  ...LETTERS.map((l) => l + ")"),
  ...["ROW)", "ITEM)", "STEP)", "CASE)"],
  ...["[TYPE:", "[OBJECTIVE:", "[SELECT:", "[CATEGORIES:", "[ID:", "[HASH:"],
  ...["[LESSON-REF:", "[PAIR:", "[PREREQ:", "[LANG:", "[MATCH:"],
  ...["[HARNESS:", "[TOLERANCE:", "MODEL:", "RUBRIC:", "WHY BEST:", "STARTER:"],
];
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const END = "(?![\\s\\S])"; // Python's \Z
const STEM = new RegExp(
  String.raw`Q\d+\.\s*([\s\S]*?)\s*(?:\(difficulty:|` +
    MARKERS.map((m) => "\\n" + esc(m)).join("|") +
    ")",
);
const grab = (re, s) => (s.match(re)?.[1] || "").trim();
const section = (label, ch) =>
  grab(
    new RegExp(
      `^${label}:\\s*([\\s\\S]*?)\\s*(?=\\n[A-Z][A-Z \\-]+:|\\nDISTRACTOR|${END})`,
      "m",
    ),
    ch,
  );
const hash = (s, n = 16) =>
  createHash("sha256").update(s).digest("hex").slice(0, n);
const slug = (s) =>
  s
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-|-$/g, "");
const optionText = (s) =>
  s.normalize("NFC").trim().replace(/\s+/g, " ").toLowerCase();

// Port of Itembank model.parse_bank/parse_question for the fields Lumen uses.
export function parseBank(text) {
  const blocks = text.split(/^(?=Q\d+\.)/m);
  const head = [];
  const items = [];
  for (const ch of blocks) {
    if (!/^Q\d+\./.test(ch.trim())) {
      if (!items.length) head.push(ch);
      continue;
    }
    items.push(parseItem(ch));
  }
  return { preamble: head.join(""), items };
}
function parseItem(ch) {
  const type = (grab(/^\[TYPE:\s*(\w+)\s*\]/m, ch) || "mc").toLowerCase();
  const q = {
    number: Number(grab(/Q(\d+)\./, ch)) || 0,
    type,
    stem: grab(STEM, ch),
    itemId: grab(/^\[ID:\s*(\S+)\s*\]/m, ch),
    contentHash: grab(/^\[HASH:\s*(\S+)\s*\]/m, ch),
    objective: grab(/\[OBJECTIVE:\s*(.*?)\]/, ch),
    obj: grab(/^\[OBJ:\s*(.*?)\s*\]/m, ch),
    src: [...ch.matchAll(/^\[SRC:\s*(.*?)\s*\]\s*$/gm)].map((m) => m[1]),
    lessonRef: grab(/\[LESSON-REF:\s*(.*?)\]/, ch),
    why: section("WHY BEST", ch),
    disc: section("KEY DISCRIMINATOR", ch),
    second: section("SECOND-BEST", ch),
    trap: section("TRAP", ch),
    raw: ch,
  };
  if (type !== "mc" && type !== "multi") return q;
  q.options = {};
  q.rationales = {};
  for (const L of LETTERS) {
    const v = grab(
      new RegExp(
        `^${L}\\)\\s*([\\s\\S]*?)\\s*(?=^[A-H]\\)|^CORRECT:|\\n\\n)`,
        "m",
      ),
      ch,
    );
    if (v) q.options[L] = v;
    q.rationales[L] = grab(
      new RegExp(
        `^-\\s*${L}\\)\\s*([\\s\\S]*?)\\s*(?=^-\\s*[A-H]\\)|^TRAP:|^CONFIDENCE:|${END})`,
        "m",
      ),
      ch,
    );
  }
  q.correct = grab(/^CORRECT:\s*(.*?)\s*$/m, ch)
    .split(/[,\s]+/)
    .map((c) => c.trim().toUpperCase())
    .filter((c) => LETTERS.includes(c));
  const select = grab(/^\[SELECT:\s*(\d+)\s*\]/m, ch);
  q.select = select ? Number(select) : q.correct.length;
  return q;
}
// "## NAME" block of a preamble, up to the next level-2 heading.
const preambleSection = (head, name) =>
  head.match(
    new RegExp(`^## ${name}\\s*$([\\s\\S]*?)(?=^## |${END})`, "m"),
  )?.[1];
// Level-3 sections of a lesson: slug -> verbatim section text (heading included).
function lessonSections(text) {
  const out = new Map();
  const re = /^(#{2,4})\s+(.+?)\s*$/gm;
  const heads = [...text.matchAll(re)];
  heads.forEach((m, i) => {
    const end = i + 1 < heads.length ? heads[i + 1].index : text.length;
    const body = text.slice(m.index, end).trim();
    if (!out.has(slug(m[2]))) out.set(slug(m[2]), body);
  });
  return out;
}
const tableRows = (block) =>
  (block || "")
    .split("\n")
    .filter((l) => l.trim().startsWith("|") && !/^\|[\s|:-]+\|$/.test(l.trim()))
    .map((l) =>
      l
        .trim()
        .replace(/^\||\|$/g, "")
        .split("|")
        .map((c) => c.trim()),
    );
// course-graph.md: title plus its source-title table, by source_object_id.
function parseGraph(text) {
  const title = tableRows(text.split(/^## /m)[0]).find(
    (r) => r[0] === "title",
  )?.[1];
  const sources = new Map(
    tableRows(preambleSection(text, "Sources"))
      .slice(1)
      .map((r) => [r[0], r[1]]),
  );
  const objectives = tableRows(preambleSection(text, "Objectives")).slice(1);
  return { title, sources, objectives };
}
const readJson = (p) => {
  try {
    return JSON.parse(fs.readFileSync(p, "utf8"));
  } catch {
    return undefined;
  }
};
const firstHeading = (text) => text.match(/^#\s+(.+?)\s*$/m)?.[1];
const HISTORY = ["_attempts", "_evidence", "_journal", ".itembank"];

// Course folders under each argument: a folder holding course-graph.md or a
// bank file is a course; otherwise its visible children are tried.
export function courseDirs(dirs) {
  const out = [];
  for (const dir of dirs) {
    const names = fs.readdirSync(dir);
    if (
      names.includes("course-graph.md") ||
      names.some((n) => n.endsWith(".md") && isBank(path.join(dir, n)))
    )
      out.push(path.resolve(dir));
    else
      for (const n of names.sort())
        if (!/^[_.]/.test(n) && fs.statSync(path.join(dir, n)).isDirectory())
          out.push(...courseDirs([path.join(dir, n)]));
  }
  return out;
}
const isBank = (p) => /^Q\d+\./m.test(fs.readFileSync(p, "utf8"));
const countFiles = (dir) => {
  let n = 0;
  for (const e of fs.readdirSync(dir, { withFileTypes: true }))
    n += e.isDirectory() ? countFiles(path.join(dir, e.name)) : 1;
  return n;
};

// Pure mapping. `validateItem` is Lumen's own item validator, passed in so the
// same rules apply here as on restore. Returns { workspace, report }.
export function importItembank(dirs, { validateItem, now = Date.now() }) {
  const w = {
    schema: 1,
    sets: [],
    folders: [],
    reviews: [],
    sessions: [],
    sources: [],
    notes: [],
    courses: [],
    evidence: [],
    questionCollections: [],
    questionDrafts: [],
    assessmentRuns: [],
    questionAttempts: [],
    questionMarks: [],
    artifacts: [],
    preferences: {
      goal: 10,
      theme: "light",
      aiEnabled: false,
      aiEndpoint: "http://localhost:11434/api/chat",
      aiModel: "llama3.2",
    },
  };
  const report = { courses: [], skipped: [], totals: {} };
  const seenText = new Map(); // content hash -> source id (dedupe copies)
  const seenItems = new Map(); // Itembank item id -> bank path
  const skip = (course, file, what, reason, extra = {}) =>
    report.skipped.push({ course, file, what, reason, ...extra });

  function addSource({ file, text, title, location, kind = "Markdown", time }) {
    const key = hash(text, 32);
    if (seenText.has(key)) return { id: seenText.get(key), duplicate: true };
    const id = "itembank-src-" + hash(file);
    w.sources.push({
      id,
      title,
      location,
      author: "",
      kind,
      current: id + "-r1",
      missing: false,
      revisions: [
        {
          id: id + "-r1",
          text,
          original: text,
          name: path.basename(file),
          modified: time,
          created: now,
        },
      ],
    });
    seenText.set(key, id);
    return { id, duplicate: false };
  }
  const mtime = (p) => Math.round(fs.statSync(p).mtimeMs);

  for (const dir of courseDirs(dirs)) {
    const name = path.basename(dir);
    const c = {
      course: name,
      path: dir,
      banks: 0,
      questions: 0,
      skippedItems: 0,
      lessons: 0,
      sources: 0,
      notes: 0,
      history: {},
    };
    report.courses.push(c);
    const rel = (p) => path.relative(dir, p);
    const graphPath = path.join(dir, "course-graph.md");
    const graph = fs.existsSync(graphPath)
      ? parseGraph(fs.readFileSync(graphPath, "utf8"))
      : undefined;
    const courseTitle = graph?.title || name;

    // Captured source text.
    for (const sub of ["_sources", "sources"]) {
      const d = path.join(dir, sub);
      if (!fs.existsSync(d)) continue;
      for (const f of fs.readdirSync(d).sort()) {
        const p = path.join(d, f);
        if (!f.endsWith(".md")) {
          if (!/\.(locator\.json|snapshot\.html)$/.test(f))
            skip(
              name,
              rel(p),
              "source original",
              "binary original not carried; its extracted text is imported",
            );
          continue;
        }
        const loc = readJson(p.replace(/\.md$/, ".locator.json"));
        const text = fs.readFileSync(p, "utf8");
        if (!text.trim()) {
          skip(name, rel(p), "source", "empty text");
          continue;
        }
        const origin = loc?.origin;
        const r = addSource({
          file: p,
          text,
          title:
            graph?.sources.get(loc?.source_id) ||
            firstHeading(text) ||
            f.replace(/\.md$/, ""),
          location:
            origin?.kind === "remote_url"
              ? origin.value
              : origin?.value
                ? path.join(dir, origin.value)
                : p,
          kind: /\.pdf\.md$/.test(f) ? "PDF" : "Markdown",
          time: mtime(p),
        });
        if (r.duplicate)
          skip(
            name,
            rel(p),
            "source",
            "same text as an already imported source",
            { sameAs: r.id },
          );
        else c.sources++;
      }
    }

    // Banks and their lessons.
    const lessonFiles = new Set();
    const topMd = fs
      .readdirSync(dir)
      .filter((f) => f.endsWith(".md"))
      .sort();
    const banks = topMd.filter((f) => isBank(path.join(dir, f)));
    const lessonSource = new Map(); // lesson file -> { id, text }
    const lessonFor = (file, title) => {
      if (lessonSource.has(file)) return lessonSource.get(file);
      const p = path.join(dir, file);
      if (!fs.existsSync(p)) return undefined;
      const text = fs.readFileSync(p, "utf8");
      const r = addSource({
        file: p,
        text,
        title: firstHeading(text) || title,
        location: p,
        time: mtime(p),
      });
      if (!r.duplicate) c.lessons++;
      const out = {
        id: r.id,
        text: w.sources.find((s) => s.id === r.id).revisions[0].text,
      };
      lessonSource.set(file, out);
      return out;
    };

    for (const f of banks) {
      const p = path.join(dir, f);
      const text = fs.readFileSync(p, "utf8");
      const { preamble, items } = parseBank(text);
      const title = firstHeading(preamble) || f.replace(/\.md$/, "");
      c.banks++;
      const terms = (preambleSection(preamble, "TERMS") || "")
        .split("\n")
        .filter(
          (l) => l.includes("|") && !/^\|?[\s|:-]+\|?$/.test(l.trim()),
        ).length;
      if (terms)
        skip(
          name,
          f,
          "glossary terms",
          "TERMS rows are card material; Anki owns cards",
          { count: terms },
        );

      // Lesson: external LESSON-SRC file, else the bank's inline ## LESSON.
      let lesson;
      const lessonSrc = grab(/^\[LESSON-SRC:\s*(.*?)\s*\]/m, preamble);
      if (lessonSrc) {
        lessonFiles.add(lessonSrc);
        lesson = lessonFor(lessonSrc, title + " (lesson)");
        if (!lesson)
          skip(name, f, "lesson", `LESSON-SRC ${lessonSrc} not found`);
      } else {
        const inline = preambleSection(preamble, "LESSON");
        if (inline?.trim()) {
          const lt = `# ${title}\n\n## LESSON\n${inline}`.trimEnd() + "\n";
          const r = addSource({
            file: p + "#LESSON",
            text: lt,
            title: title + " (lesson)",
            location: p,
            time: mtime(p),
          });
          if (!r.duplicate) c.lessons++;
          lesson = { id: r.id, text: lt };
        }
      }
      const sections = lesson ? lessonSections(lesson.text) : new Map();
      const registry = (preambleSection(preamble, "SOURCES") || "").trim();

      // Citation record: provenance for every item, no keys or options.
      const lines = [
        `# Itembank citation record: ${title}`,
        "",
        `Original bank: ${p}`,
        `Course: ${courseTitle}`,
        "",
        ...(registry ? ["## Bank sources", "", registry, ""] : []),
        "## Items",
        "",
      ];
      const itemLine = new Map();
      for (const q of items) {
        const l = [
          `Q${q.number}`,
          `Itembank ID ${q.itemId || "(none)"}`,
          q.contentHash && `hash ${q.contentHash}`,
          `type ${q.type}`,
          q.objective && `objective ${q.objective}`,
          q.obj && `OBJ ${q.obj}`,
          ...q.src.map((s) => `SRC ${s}`),
          q.lessonRef && `lesson section "${q.lessonRef}"`,
        ]
          .filter(Boolean)
          .join(" · ");
        itemLine.set(q, l);
        lines.push("- " + l);
      }
      const record = addSource({
        file: p + "#citations",
        text: lines.join("\n") + "\n",
        title: `${title} (Itembank citation record)`,
        location: p,
        time: mtime(p),
      });
      const recordText = w.sources.find((s) => s.id === record.id).revisions[0]
        .text;

      const collection = {
        id: "itembank-bank-" + hash(p),
        title,
        items: [],
        updated: mtime(p),
      };
      for (const q of items) {
        const where = { number: q.number, itembankId: q.itemId || undefined };
        const drop = (reason) => {
          c.skippedItems++;
          skip(name, f, "question", reason, where);
        };
        if (q.type !== "mc" && q.type !== "multi") {
          drop(`item type "${q.type}" has no Lumen equivalent yet`);
          continue;
        }
        if (!q.stem || !q.correct.length || Object.keys(q.options).length < 2) {
          drop(
            "Itembank's own parser would reject it (missing stem, options or CORRECT)",
          );
          continue;
        }
        if (q.itemId && seenItems.has(q.itemId)) {
          drop(
            `duplicate Itembank ID, already imported from ${seenItems.get(q.itemId)}`,
          );
          continue;
        }
        const qid = "itembank-" + (q.itemId || hash(p) + "-q" + q.number);
        const section = q.lessonRef && sections.get(slug(q.lessonRef));
        const source = section
          ? {
              id: lesson.id,
              revision: lesson.id + "-r1",
              title: w.sources.find((s) => s.id === lesson.id).title,
              excerpt: section,
            }
          : {
              id: record.id,
              revision: record.id + "-r1",
              title: `${title} (Itembank citation record)`,
              excerpt: itemLine.get(q),
            };
        const letters = Object.keys(q.options);
        const explanation = [
          q.why,
          q.disc && `Key discriminator: ${q.disc}`,
          q.second && `Second best: ${q.second}`,
          q.trap && `Trap: ${q.trap}`,
        ]
          .filter(Boolean)
          .join("\n\n");
        const item = {
          id: qid,
          revision: 1,
          prompt: q.stem,
          format:
            q.type === "multi" || q.correct.length > 1
              ? "multiple-response"
              : "single-choice",
          options: letters.map((L) => ({
            id: `${qid}-${L}`,
            text: q.options[L],
            rationale: q.rationales[L] || "",
          })),
          key: q.correct.map((L) => `${qid}-${L}`),
          rule: "exact-set-v1",
          explanation,
          hints: q.lessonRef
            ? [`Review the lesson section "${q.lessonRef}".`]
            : [],
          source,
        };
        if (q.correct.some((L) => !q.options[L])) {
          drop(
            `CORRECT names option ${q.correct.find((L) => !q.options[L])}, which does not exist`,
          );
          continue;
        }
        if (q.type === "multi" && q.select !== q.correct.length) {
          drop(`SELECT is ${q.select} but CORRECT lists ${q.correct.length}`);
          continue;
        }
        if (!recordText.includes(itemLine.get(q)) && !section) {
          drop("no verbatim passage to cite");
          continue;
        }
        try {
          validateItem(item);
        } catch (e) {
          drop(`Lumen rejects it: ${e.message}`);
          continue;
        }
        collection.items.push(item);
        if (q.itemId) seenItems.set(q.itemId, path.join(name, f));
        c.questions++;
      }
      if (collection.items.length) w.questionCollections.push(collection);
      else skip(name, f, "bank", "no importable questions");
      c.citationRecords = (c.citationRecords || 0) + (record.duplicate ? 0 : 1);
    }

    // Standalone lesson files no bank points at.
    for (const f of topMd)
      if (!banks.includes(f) && !lessonFiles.has(f) && /lesson/i.test(f)) {
        lessonFiles.add(f);
        lessonFor(f, f.replace(/\.md$/, ""));
      }

    // Course graph -> AI-draft note.
    if (graph) {
      const t = fs.readFileSync(graphPath, "utf8");
      w.notes.push({
        id: "itembank-graph-" + hash(graphPath),
        title: `Course graph: ${courseTitle}`,
        body: `Imported from ${graphPath}. Objectives: ${graph.objectives.length}.\n\n${t}`,
        created: mtime(graphPath),
        updated: mtime(graphPath),
        authorship: "AI draft",
        reviewed: false,
      });
      c.notes++;
      skip(
        name,
        "course-graph.md",
        "course structure",
        "Lumen courses need card sets and activities; kept as a note until the V4 course graph",
        { objectives: graph.objectives.length },
      );
    }

    // Learner notes.
    const notesJson = readJson(path.join(dir, "_notes", "notes.md.json"));
    for (const n of notesJson?.notes || []) {
      const body = (n.learner_wording || "").trim();
      if (!body) {
        skip(name, "_notes/notes.md.json", "note", "empty learner wording", {
          noteId: n.note_id,
        });
        continue;
      }
      w.notes.push({
        id: "itembank-note-" + n.note_id,
        title: body.length > 70 ? body.slice(0, 67) + "..." : body,
        body: `${body}\n\n(Itembank note ${n.note_id}, ${n.epistemic_role || "note"}, from ${path.join(dir, "_notes/notes.md")})`,
        created: Date.parse(n.created_at) || now,
        updated: Date.parse(n.updated_at) || now,
        authorship: n.authorship === "learner" ? "learner" : "AI draft",
        reviewed: n.authorship === "learner",
      });
      c.notes++;
    }

    // Other top-level Markdown that is neither bank, lesson nor graph.
    for (const f of topMd)
      if (!banks.includes(f) && !lessonFiles.has(f) && f !== "course-graph.md")
        skip(name, f, "markdown", "not a bank, lesson or course graph");

    // History is counted, not imported.
    for (const h of HISTORY) {
      const d = path.join(dir, h);
      if (fs.existsSync(d)) c.history[h] = countFiles(d);
    }
    if (Object.keys(c.history).length)
      skip(
        name,
        Object.keys(c.history).join(", "),
        "learner history",
        "attempts, evidence and journals are not mapped to Lumen runs",
        { files: c.history },
      );
  }
  const sum = (k) => report.courses.reduce((n, c) => n + (c[k] || 0), 0);
  report.totals = {
    courses: report.courses.length,
    banks: sum("banks"),
    collections: w.questionCollections.length,
    questions: sum("questions"),
    skippedQuestions: sum("skippedItems"),
    lessons: sum("lessons"),
    sources: w.sources.length,
    notes: w.notes.length,
  };
  return { workspace: w, report };
}

export const backup = (workspace, exported = new Date().toISOString()) => ({
  format: "lumen-backup",
  version: 1,
  exported,
  workspace,
});

async function main(argv) {
  const out = argv[argv.indexOf("--out") + 1];
  const dirs = argv.filter((a, i) => a !== "--out" && argv[i - 1] !== "--out");
  if (!argv.includes("--out") || !out || !dirs.length) {
    console.error(
      "Usage: itembank-to-lumen.mjs --out work/<name>.json <itembank course dir>...",
    );
    process.exit(2);
  }
  const root = path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    "../..",
  );
  const target = path.resolve(out);
  // Learner content must never be committable.
  try {
    execFileSync("git", [
      "-C",
      root,
      "check-ignore",
      "-q",
      path.relative(root, target),
    ]);
  } catch {
    console.error(
      `Refusing to write ${out}: it is not Git-ignored. Use work/.`,
    );
    process.exit(2);
  }
  const { createServer } = await import("vite");
  const vite = await createServer({
    root,
    configFile: false,
    logLevel: "silent",
    server: { middlewareMode: true },
    appType: "custom",
  });
  try {
    const { validate } = await vite.ssrLoadModule("/src/storage.ts");
    const { validateItem, validateBindings } =
      await vite.ssrLoadModule("/src/assessment.ts");
    const { workspace, report } = importItembank(dirs, { validateItem });
    const data = backup(workspace);
    validate(JSON.parse(JSON.stringify(data)));
    for (const c of workspace.questionCollections)
      validateBindings(workspace, c);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, JSON.stringify(data));
    const reportPath = target.replace(/\.json$/, "") + ".report.json";
    fs.writeFileSync(reportPath, JSON.stringify(report, null, 2));
    console.log(JSON.stringify(report.totals));
    const reasons = {};
    for (const s of report.skipped)
      reasons[`${s.what}: ${s.reason}`] =
        (reasons[`${s.what}: ${s.reason}`] || 0) + 1;
    console.log("Skipped by reason:");
    for (const [r, n] of Object.entries(reasons).sort((a, b) => b[1] - a[1]))
      console.log(`  ${n} × ${r}`);
    console.log(
      `Wrote ${out} (${fs.statSync(target).size} bytes) and ${path.relative(process.cwd(), reportPath)}`,
    );
  } finally {
    await vite.close();
  }
}
if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
)
  await main(process.argv.slice(2));
