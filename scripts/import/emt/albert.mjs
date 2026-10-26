// Parser for the "Albert Output-2" / itembank authoring markdown used by the EMT banks:
//   Q<n>. stem   (difficulty: x)
//   [TYPE: multi|table|dnd|build|short] [SELECT: n] [CATEGORIES: a | b] [OBJECTIVE: ..]
//   A) option ... / ROW) text :: category / ITEM) ... / STEP) ...
//   CORRECT: A, C
//   WHY BEST: / KEY DISCRIMINATOR: / SECOND-BEST: / DISTRACTOR ANALYSIS: / TRAP: / CONFIDENCE:
const FIELD_RE =
  /^(CORRECT|WHY BEST|KEY DISCRIMINATOR|SECOND-BEST|DISTRACTOR ANALYSIS|TRAP|CONFIDENCE|MODEL|RUBRIC):\s*(.*)$/;
const TAG_RE = /^\[([A-Z-]+):\s*(.*)\]\s*$/;
const OPT_RE = /^([A-F])\)\s+(.+)$/;
const PAIR_RE = /^(ROW|ITEM)\)\s+(.+?)\s+::\s+(.+?)\s*$/;
const STEP_RE = /^STEP\)\s+(.+?)\s*$/;
const Q_RE = /^Q(\d+[a-z]?)\.\s+(.*)$/;
const SPECIAL = /^(\[|[A-F]\)\s|ROW\)|ITEM\)|STEP\))/;

export function parseAlbert(text) {
  const lines = text.split(/\r?\n/);
  const blocks = [];
  let cur = null;
  const close = () => {
    if (cur) blocks.push(cur);
    cur = null;
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const q = Q_RE.exec(line);
    if (q) {
      close();
      let stem = q[2];
      let diff;
      cur = {
        label: "Q" + q[1],
        num: parseInt(q[1], 10),
        prompt: "",
        difficulty: undefined,
        tags: {},
        options: [],
        pairs: [],
        steps: [],
        fields: {},
        distractors: [],
        line: i + 1,
      };
      // Continuation lines of a wrapped stem.
      let j = i + 1;
      while (
        j < lines.length &&
        lines[j].trim() &&
        !SPECIAL.test(lines[j]) &&
        !FIELD_RE.test(lines[j]) &&
        !Q_RE.test(lines[j]) &&
        !/^#{1,6}\s/.test(lines[j])
      ) {
        stem += " " + lines[j].trim();
        j++;
      }
      const d = /\s*\(difficulty:\s*([^)]+)\)\s*$/.exec(stem);
      if (d) {
        diff = d[1].trim();
        stem = stem.slice(0, d.index);
      }
      cur.prompt = stem.trim();
      cur.difficulty = diff;
      i = j - 1;
      continue;
    }
    if (!cur) continue;
    if (/^#{1,3}\s/.test(line) || /^---\s*$/.test(line)) {
      close();
      continue;
    }
    const tag = TAG_RE.exec(line);
    if (tag) {
      cur.tags[tag[1]] = tag[2].trim();
      continue;
    }
    let m;
    if ((m = OPT_RE.exec(line))) {
      cur.options.push({ label: m[1], text: m[2].trim() });
      continue;
    }
    if ((m = PAIR_RE.exec(line))) {
      cur.pairs.push({ text: m[2].trim(), category: m[3].trim() });
      continue;
    }
    if ((m = STEP_RE.exec(line))) {
      cur.steps.push(m[1]);
      continue;
    }
    if ((m = FIELD_RE.exec(line))) {
      let val = m[2];
      const key = m[1];
      if (key === "DISTRACTOR ANALYSIS" || key === "RUBRIC") {
        let j = i + 1;
        const bullets = [];
        while (j < lines.length && (/^\s*-\s/.test(lines[j]) || /^\s+\S/.test(lines[j]))) {
          if (/^\s*-\s/.test(lines[j])) bullets.push(lines[j].replace(/^\s*-\s+/, "").trim());
          else if (bullets.length) bullets[bullets.length - 1] += " " + lines[j].trim();
          j++;
        }
        i = j - 1;
        if (key === "DISTRACTOR ANALYSIS") cur.distractors = bullets;
        else cur.fields.RUBRIC = bullets.join("\n");
        continue;
      }
      let j = i + 1;
      while (
        j < lines.length &&
        lines[j].trim() &&
        !FIELD_RE.test(lines[j]) &&
        !Q_RE.test(lines[j]) &&
        !TAG_RE.test(lines[j]) &&
        !/^#{1,6}\s/.test(lines[j])
      ) {
        val += " " + lines[j].trim();
        j++;
      }
      i = j - 1;
      cur.fields[key] = val.trim();
    }
  }
  close();
  return blocks;
}

// Split an Albert block's DISTRACTOR ANALYSIS bullets into per-option notes and loose notes.
export function splitDistractors(bullets) {
  const byLabel = {};
  const loose = [];
  for (const b of bullets) {
    const m = /^([A-F])\)\s+(.*)$/.exec(b);
    if (m) byLabel[m[1]] = m[2];
    else loose.push(b);
  }
  return { byLabel, loose };
}

export function parseCorrectLetters(s) {
  return (String(s).match(/\b[A-F]\b/g) ?? []).filter((x, i, a) => a.indexOf(x) === i);
}
