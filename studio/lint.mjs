// Mechanical teaching-quality checks from docs/TEACHING-GUIDANCE.md. These catch
// missing structure only. They are warnings, never a teaching-quality verdict.
import { translationModelProblems, translationProblem } from "./core/study-sheet.ts";

export function lintStudySheet(sheet) {
  const w = [];
  const qs = Array.isArray(sheet?.questions) ? sheet.questions : [];
  for (const q of qs) {
    const id = q?.id ?? "?";
    // v2 guide: collected work carries no steps by design; items need a source location.
    if (sheet?.schema === "lumen-study-sheet-2") {
      if (q?.collected === true) continue;
      if (!q?.ref) w.push({ question: id, gate: "G9", message: "No ref (the source's own number and page). The item stays a draft in Lumen." });
      if (!q?.check && !q?.table && !q?.patternTable && !q?.modelAnswer && !q?.translation && !q?.predict && !(q?.readings || []).some((r) => r?.check)) w.push({ question: id, gate: "G10", message: "No check. The learner can only self-mark it." });
    }
    if (q?.translation && translationProblem(q.translation) === null)
      for (const m of translationModelProblems(q.translation)) w.push({ question: id, gate: "TB1", message: m + " Fix the pattern or the model." });
    const steps = Array.isArray(q?.steps) ? q.steps : [];
    if (steps.length < 2) w.push({ question: id, gate: "G5", message: "Only one step. Show each consequential calculation and where each number came from." });
    if (typeof q?.teach === "string" && q.teach.trim().length < 20) w.push({ question: id, gate: "G6", message: "Teach line is very short. Say why the method applies." });
    if (!q?.visual && !(q?.readings?.length)) w.push({ question: id, gate: "G4", message: "No picture or reading. Consider a listing, table or slot model when it helps." });
    const text = [q?.prompt, ...steps, q?.teach].filter((t) => typeof t === "string").join(" ");
    if (/\bC\(\d+\s*,\s*\d+\)/.test(text) && !/choose|select|unordered|group/i.test(text)) w.push({ question: id, gate: "G5", message: "Uses C(n,k) without saying what is chosen from what." });
    if (!q?.sourceId && !q?.noteId && !sheet?.source?.label) w.push({ question: id, gate: "G8", message: "No source label or reference." });
  }
  for (const st of Array.isArray(sheet?.styles) ? sheet.styles : []) {
    if (!qs.some((q) => q?.style === st.id)) w.push({ question: null, gate: "G7", message: `Style ${st.id} has no questions.` });
  }
  return w;
}
