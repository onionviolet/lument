// Parser for scenario items: "**E2-1.** stem", lettered options, then a "**Key:** B. **Source:** ..." line.
import { cleanMd } from "./common.mjs";

const HEAD_RE = /^\*\*(E\d+-\d+)\.\*\*\s*(.*)$/;

export function parseScenarios(text) {
  const lines = text.split(/\r?\n/);
  const out = [];
  let cur = null;
  const close = () => {
    if (cur) out.push(cur);
    cur = null;
  };
  for (const line of lines) {
    const h = HEAD_RE.exec(line);
    if (h) {
      close();
      cur = { label: h[1], prompt: h[2].trim(), options: [], meta: "" };
      continue;
    }
    if (!cur) continue;
    if (/^#{1,6}\s/.test(line) || /^---\s*$/.test(line)) {
      close();
      continue;
    }
    const t = line.trim();
    let m;
    if ((m = /^([A-F])\.\s+(.+)$/.exec(t))) cur.options.push({ label: m[1], text: cleanMd(m[2]) });
    else if (t.startsWith("**Key:**")) cur.meta = t;
    else if (cur.meta && t) cur.meta += " " + t;
  }
  close();
  for (const s of out) {
    s.prompt = cleanMd(s.prompt);
    s.fields = scenarioFields(s.meta);
  }
  return out;
}

export function scenarioFields(meta) {
  const f = {};
  const re = /\*\*([A-Za-z ]+):\*\*\s*([\s\S]*?)(?=\s*\*\*[A-Za-z ]+:\*\*|$)/g;
  let m;
  while ((m = re.exec(meta))) f[m[1].trim().toLowerCase()] = m[2].trim();
  return f;
}

// "A overweights ownership; C invents ..." -> { A: ..., C: ... }; "A and C overapply x" -> both.
export function attractionByLetter(text) {
  const out = {};
  for (const part of String(text ?? "").split(/;\s*/)) {
    const m = /^([A-F](?:\s+and\s+[A-F])*)\s+(.*?)\.?$/.exec(part.trim());
    if (m) for (const L of m[1].match(/[A-F]/g)) out[L] = cleanMd(m[2]);
  }
  return out;
}
