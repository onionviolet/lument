// Converters from parsed blocks to Lumen ChoiceItem drafts. Pure functions, no I/O.
import {
  cleanMd,
  firstPage,
  letterId,
  letterIndex,
  optKey,
  mapMentalAction,
  mapTarget,
  parseCitation,
  VIRGINIA_NOTE,
  VIRGINIA_RE,
} from "./common.mjs";
import { parseCorrectLetters, splitDistractors } from "./albert.mjs";
import { boldSequence, lettersOf, whyAttracts } from "./exam1.mjs";
import { attractionByLetter } from "./scenarios.mjs";

export const RULE = {
  "single-choice": "exact-set-v1",
  "multiple-response": "exact-set-v1",
  "options-table": "exact-table-v1",
  "build-list": "exact-sequence-v1",
  ordering: "exact-sequence-v1",
};

const skip = (label, reason) => ({ skipped: { label, reason } });

/**
 * Spec -> ChoiceItem. spec:
 *  n, label, prompt, format, options:[{text,rationale}], rows?:[{text,rationale}],
 *  key: option indexes (single/multi/sequence) | per-row option index (table),
 *  explanation, pages?, aaosChapter?, nremtDomain?, target, mentalAction?, pediatric?,
 *  citation?, virginiaScope (text scanned for Virginia), select?
 */
export function makeItem(ctx, spec) {
  const { batchId, file, sourceTitle, retrieved, edition = "AAOS 12e (per source)" } = ctx;
  const fail = (r) => skip(spec.label, r);
  if (!spec.prompt) return fail("empty prompt");
  if (spec.options.length < 2) return fail("fewer than 2 options");
  if (spec.options.length > 26) return fail("more than 26 options");
  if (spec.options.some((o) => !o.text)) return fail("empty option text");
  const seen = new Set(spec.options.map((o) => optKey(o.text)));
  if (seen.size !== spec.options.length) return fail("duplicate option text");

  const options = spec.options.map((o, i) => ({
    id: letterId(i),
    text: o.text,
    rationale: o.rationale ?? "",
  }));
  let rows;
  let key;
  const f = spec.format;
  if (f === "options-table") {
    if (!spec.rows || spec.rows.length < 2 || spec.rows.length > 12)
      return fail("options table needs 2-12 rows");
    if (spec.rows.some((r) => !r.text)) return fail("empty row text");
    if (new Set(spec.rows.map((r) => optKey(r.text))).size !== spec.rows.length)
      return fail("duplicate row text");
    if (spec.key.length !== spec.rows.length || spec.key.some((k) => !(k >= 0 && k < options.length)))
      return fail("table key does not cover every row");
    rows = spec.rows.map((r, i) => ({ id: "r" + (i + 1), text: r.text, rationale: r.rationale ?? "" }));
    key = rows.map((r, i) => `${r.id}=${options[spec.key[i]].id}`);
  } else {
    if (!spec.key.length) return fail("no key");
    if (spec.key.some((k) => !(k >= 0 && k < options.length)) || new Set(spec.key).size !== spec.key.length)
      return fail("key does not match options");
    key = spec.key.map((k) => options[k].id);
    if (f === "single-choice" && key.length !== 1) return fail("single choice with multiple keys");
    if (f === "ordering" && key.length !== options.length) return fail("ordering key does not use every option");
    if (f === "build-list" && (key.length < 2 || key.length >= options.length))
      return fail("build list needs an ordered subset with a distractor");
  }

  const keyedText = spec.key
    .filter((k) => k >= 0)
    .map((k) => spec.options[k]?.text ?? "")
    .join(" ");
  const virginia = VIRGINIA_RE.test(`${spec.prompt} ${keyedText} ${spec.explanation ?? ""}`);

  const meta = { status: "draft", keyOrigin: "agent", batchId };
  meta.origin = { file, label: spec.label };
  meta.jurisdiction = virginia ? "virginia" : "national";
  meta.target = spec.target;
  if (spec.nremtDomain) meta.nremtDomain = spec.nremtDomain;
  if (spec.aaosChapter !== undefined) meta.aaosChapter = spec.aaosChapter;
  if (spec.aaosPages) meta.aaosPages = spec.aaosPages;
  if (spec.pediatric !== undefined) meta.pediatric = spec.pediatric;
  if (spec.mentalAction) meta.mentalAction = spec.mentalAction;
  const trainingVariant =
    (f === "multiple-response" && !((options.length === 5 && key.length === 2) || (options.length === 6 && key.length === 3))) ||
    (f === "single-choice" && options.length !== 4);
  if (trainingVariant) meta.trainingVariant = true;
  const noteParts = ["Imported draft; the key was written by an agent and needs learner confirmation."];
  if (spec.citation) noteParts.push(`Source cites: ${spec.citation}.`);
  if (spec.extraNote) noteParts.push(spec.extraNote);
  if (virginia) noteParts.push(VIRGINIA_NOTE);
  meta.audit = {
    provenance: {
      origin: file,
      author: "agent-written for the learner (per source header)",
      retrieved,
      edition,
    },
    rights: "unknown",
    currency: { basis: "NREMT test plan Spring 2025 / AAOS 12e", checked: "" },
    accuracy: "unchecked",
    note: noteParts.join(" "),
  };

  const source = { id: "", revision: "", title: `${sourceTitle} (unbound)`, excerpt: "" };
  const page = spec.page ?? firstPage(spec.aaosPages);
  if (page !== undefined) source.page = page;

  const item = {
    id: `${batchId}:${spec.n}`,
    revision: 1,
    prompt: spec.prompt,
    format: f,
    options,
  };
  if (rows) item.rows = rows;
  item.key = key;
  item.rule = RULE[f];
  item.explanation = spec.explanation ?? "";
  item.hints = [];
  item.source = source;
  item.meta = meta;
  return { item, virginia };
}

function explanationOf(fields, loose) {
  const parts = [];
  if (fields["WHY BEST"]) parts.push(cleanMd(fields["WHY BEST"]));
  if (fields["KEY DISCRIMINATOR"]) parts.push("Key discriminator: " + cleanMd(fields["KEY DISCRIMINATOR"]));
  if (fields["SECOND-BEST"]) parts.push("Second best: " + cleanMd(fields["SECOND-BEST"]));
  if (fields["TRAP"]) parts.push("Trap: " + cleanMd(fields["TRAP"]));
  if (loose?.length) parts.push("Notes: " + loose.map(cleanMd).join(" "));
  return parts.join("\n\n");
}

/** Albert-format block (parseAlbert) -> spec or skip. */
export function albertToSpec(b, defaults) {
  const type = (b.tags.TYPE ?? "mc").toLowerCase();
  const { byLabel, loose } = splitDistractors(b.distractors);
  const explanation = explanationOf(b.fields, loose);
  const base = {
    n: b.num,
    label: (defaults.labelPrefix ? defaults.labelPrefix + " " : "") + b.label,
    prompt: cleanMd(b.prompt),
    explanation,
    target: defaults.target,
    ...defaults.perBlock?.(b),
  };
  if (type === "short" || b.fields.MODEL !== undefined)
    return { skip: skip(base.label, "short-answer item (no choice structure)").skipped };
  if (type === "mc" || type === "multi") {
    if (b.options.length < 2) return { skip: skip(base.label, "no lettered options").skipped };
    const letters = parseCorrectLetters(b.fields.CORRECT ?? "");
    if (!letters.length) return { skip: skip(base.label, "no CORRECT line").skipped };
    const labels = b.options.map((o) => o.label);
    if (letters.some((l) => !labels.includes(l))) return { skip: skip(base.label, "CORRECT names a missing option").skipped };
    const sel = b.tags.SELECT ? Number(b.tags.SELECT) : undefined;
    if (sel && type === "multi" && sel !== letters.length)
      return { skip: skip(base.label, "SELECT count disagrees with CORRECT").skipped };
    const format = type === "multi" ? "multiple-response" : "single-choice";
    if (format === "single-choice" && letters.length !== 1)
      return { skip: skip(base.label, "single choice with several CORRECT letters").skipped };
    return {
      spec: {
        ...base,
        format,
        options: b.options.map((o) => ({ text: cleanMd(o.text), rationale: cleanMd(byLabel[o.label] ?? "") })),
        key: letters.map((l) => b.options.findIndex((o) => o.label === l)),
      },
    };
  }
  if (type === "table" || type === "dnd") {
    const cats = (b.tags.CATEGORIES ?? "").split("|").map((c) => cleanMd(c)).filter(Boolean);
    if (cats.length < 2) return { skip: skip(base.label, "no CATEGORIES line").skipped };
    if (b.pairs.length < 2) return { skip: skip(base.label, "fewer than 2 rows").skipped };
    const idx = b.pairs.map((p) => cats.findIndex((c) => optKey(c) === optKey(p.category)));
    if (idx.some((i) => i < 0)) return { skip: skip(base.label, "a row names an unknown category").skipped };
    return {
      spec: {
        ...base,
        format: "options-table",
        options: cats.map((c) => ({ text: c, rationale: "" })),
        rows: b.pairs.map((p) => ({ text: cleanMd(p.text), rationale: "" })),
        key: idx,
      },
    };
  }
  if (type === "build") {
    if (b.steps.length < 2) return { skip: skip(base.label, "fewer than 2 steps").skipped };
    // STEP lines are listed in the correct order; every step is used, so this is an ordering item.
    return {
      spec: {
        ...base,
        format: "ordering",
        options: b.steps.map((s) => ({ text: cleanMd(s), rationale: "" })),
        key: b.steps.map((_, i) => i),
      },
    };
  }
  return { skip: skip(base.label, `unsupported TYPE ${type}`).skipped };
}

/** Prose exam item + key entry -> spec or skip. */
export function examToSpec(it, section, keyEntry, defaults) {
  const label = defaults.labelPrefix ? `${defaults.labelPrefix} ${it.label}` : it.label;
  const s = (r) => ({ skip: { label, reason: r } });
  if (!keyEntry) return s("no answer key entry");
  const explanation = cleanMd(keyEntry.raw);
  const base = {
    n: defaults.indexOf(it.label),
    label,
    prompt: it.prompt,
    explanation,
    target: section?.letter === "D" && defaults.dTarget ? defaults.dTarget : defaults.target,
    nremtDomain: section?.domain,
    aaosChapter: section?.chapters?.length === 1 ? section.chapters[0] : undefined,
    extraNote: section?.chapters?.length
      ? `Chapter taken from the section header (ch ${section.chapters.join(", ")}).`
      : undefined,
  };
  const why = whyAttracts(keyEntry.raw);
  if (it.format === "mc" || it.format === "mr") {
    const letters = lettersOf(keyEntry.answer);
    if (!letters.length) return s("no answer letters in key");
    if (letters.some((l) => !it.options.some((o) => o.label === l))) return s("key names a missing option");
    if (it.format === "mc" && letters.length !== 1) return s("single choice with several key letters");
    if (it.format === "mr" && it.select && it.select !== letters.length) return s("select count disagrees with key");
    return {
      spec: {
        ...base,
        format: it.format === "mc" ? "single-choice" : "multiple-response",
        options: it.options.map((o) => ({ text: o.text, rationale: letters.includes(o.label) ? "" : (why[o.label] ?? "") })),
        key: letters.map((l) => it.options.findIndex((o) => o.label === l)),
      },
    };
  }
  if (it.format === "build") {
    const letters = lettersOf(keyEntry.answer);
    if (letters.length < 2) return s("no ordered letters in key");
    if (letters.some((l) => !it.options.some((o) => o.label === l))) return s("key names a missing option");
    return {
      spec: {
        ...base,
        format: letters.length === it.options.length ? "ordering" : "build-list",
        options: it.options.map((o) => ({ text: o.text, rationale: "" })),
        key: letters.map((l) => it.options.findIndex((o) => o.label === l)),
      },
    };
  }
  if (it.format === "table" || it.format === "dnd") {
    const cols = it.format === "table" ? it.columns : it.categories;
    if (cols.length < 2) return s("no columns or categories");
    if (it.rows.length < 2) return s("fewer than 2 rows");
    const bold = boldSequence(keyEntry.raw).slice(0, it.rows.length);
    if (bold.length < it.rows.length) return s("key has fewer answers than rows");
    const first = (x) => optKey(x).split(/[^a-z0-9]+/)[0];
    const idx = bold.map((b) => {
      const hits = cols.map((c, i) => (first(c) === first(b) ? i : -1)).filter((i) => i >= 0);
      return hits.length === 1 ? hits[0] : -1;
    });
    if (idx.some((i) => i < 0)) return s("could not match key answers to columns");
    return {
      spec: {
        ...base,
        format: "options-table",
        options: cols.map((c) => ({ text: c, rationale: "" })),
        rows: it.rows.map((r) => ({ text: r.text, rationale: "" })),
        key: idx,
      },
    };
  }
  return s("unsupported item type");
}

/** Scenario (E2-n) -> spec or skip. */
export function scenarioToSpec(sc, n, defaults) {
  const label = `${defaults.labelPrefix} ${sc.label}`;
  const s = (r) => ({ skip: { label, reason: r } });
  const f = sc.fields;
  const letters = parseCorrectLetters(f.key ?? "");
  if (letters.length !== 1) return s("key is not a single letter");
  if (sc.options.length < 2 || !sc.options.some((o) => o.label === letters[0])) return s("key names a missing option");
  const attr = attractionByLetter(f["distractor attraction"]);
  const cite = parseCitation(f.source);
  return {
    spec: {
      n,
      label,
      prompt: sc.prompt,
      format: "single-choice",
      options: sc.options.map((o) => ({ text: o.text, rationale: o.label === letters[0] ? "" : (attr[o.label] ?? "") })),
      key: [sc.options.findIndex((o) => o.label === letters[0])],
      explanation: [f["decisive clue"] && "Decisive clue: " + cleanMd(f["decisive clue"])].filter(Boolean).join("\n\n"),
      target: mapTarget(f.predicts, defaults.target),
      mentalAction: mapMentalAction(f["mental action"]),
      aaosChapter: cite.aaosChapter,
      aaosPages: cite.aaosPages,
      citation: f.source ? cleanMd(f.source).replace(/\.$/, "") : undefined,
    },
  };
}

export { letterIndex };
