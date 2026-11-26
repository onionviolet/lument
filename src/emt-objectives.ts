import type { Workspace } from "./model";
import { pool, type Placed } from "./emt";
import { demand, type ChoiceItem } from "./assessment";

export interface ChapterObjective { id: string; kind: "knowledge" | "skill"; text: string; }
const header = (text: string, name: string) => new RegExp(`^${name}\\s*$`, "im").exec(text);
const stop = (text: string) => header(text, "Readings and Preparation|Reading Assignments|Support Materials|Teaching Tips|Enhancements|Unit Activities|Pre-Lecture");
function entries(section: string, kind: ChapterObjective["kind"]): ChapterObjective[] {
  const chunks = section.trim().split(/\n\s*\n/).map((s) => s.replace(/\s+/g, " ").trim()).filter(Boolean);
  const starts = /^(?:\d+\s*[.)]\s*|(?:Define|Describe|Discuss|Explain|Identify|List|Recognize|Demonstrate|Perform|Compare|Differentiate|Summarize|Understand|State|Distinguish|Review|Outline|Indicate|Provide|Name|Assess|Use|Determine|Apply|Illustrate|Relate|Identify|Recognise)\b)/i;
  const numbered = chunks.some((chunk) => /^\d+\s*[.)]/.test(chunk));
  const out: ChapterObjective[] = [];
  for (const chunk of chunks) {
    if (/^there (?:are|is) no skills objectives/i.test(chunk)) continue;
    if (numbered ? /^\d+\s*[.)]/.test(chunk) : starts.test(chunk)) out.push({ id: `${kind}-${out.length + 1}`, kind, text: chunk.replace(/^\d+\s*[.)]\s*/, "") });
    else if (out.length) out[out.length - 1].text += " " + chunk;
  }
  return out;
}
export function extractObjectives(text: string): ChapterObjective[] {
  const knowledge = header(text, "Knowledge Objectives"), skills = header(text, "Skills Objectives");
  if (!knowledge || !skills || skills.index <= knowledge.index) return [];
  const afterSkills = text.slice(skills.index + skills[0].length);
  const end = stop(afterSkills);
  // If the source does not expose a clear ending, refuse to absorb subsequent lesson text.
  const skillText = end ? afterSkills.slice(0, end.index) : "";
  return [...entries(text.slice(knowledge.index + knowledge[0].length, skills.index), "knowledge"), ...entries(skillText, "skill")];
}
const STOP = new Set("about after also and are based care describe discuss each emt emts explain for from how including into list management necessary objective patient patients perform process related should signs steps symptoms that the their these this those treatment use when with".split(" "));
function words(s: string) { return new Set((s.toLowerCase().match(/[a-z][a-z]+/g) || []).filter((v) => v.length > 3 && !STOP.has(v))); }
// Lexical hints are suggestions for a person to inspect, not coverage judgments.
export function objectiveCandidates(objective: ChapterObjective, items: Placed[]): Placed[] {
  if (objective.kind === "skill") return [];
  const ow = words(objective.text);
  if (!ow.size) return [];
  return items.map((p) => {
    const content = [p.q.prompt, p.q.case?.text || "", ...p.q.options.map((o) => o.text)].join(" ");
    const qw = words(content); let common = 0;
    for (const word of ow) if (qw.has(word)) common++;
    return { p, common };
  }).filter((x) => x.common >= 2).sort((a, b) => b.common - a.common).slice(0, 8).map((x) => x.p);
}
export function chapterObjectives(w: Workspace, chapter: number, items?: Placed[]) {
  const pattern = new RegExp(`\\b(?:ch(?:apter)?[ .-]*0*${chapter})(?!\\d)`, "i");
  const candidates = w.sources.filter((s) => pattern.test(s.title) && /(?:outline|objectives)/i.test(s.title));
  for (const source of candidates) {
    const revision = source.revisions.find((r) => r.id === source.current);
    if (!revision) continue;
    const objectives = extractObjectives(revision.text);
    if (objectives.length) return { source, revision, objectives, items: items ?? pool(w, { chapters: [chapter] }) };
  }
  return undefined;
}

// The same sentence can appear on two different source pages. Both locators
// belong in the chapter chooser, while repeated citations on one page collapse.
export function chapterPracticeMaterials(w: Workspace, chapter: number) {
  const matches = pool(w, { chapters: [chapter] });
  const pattern = new RegExp(`\\b(?:ch(?:apter)?[ .-]*0*${chapter})(?!\\d)`, "i");
  const bySource = new Map(w.sources.map(source => [source.id, source]));
  const seen = new Map<string, Set<string>>();
  const sources: ChoiceItem["source"][] = [];
  function add(citation: ChoiceItem["source"]) {
    const locator = JSON.stringify([citation.id, citation.revision, citation.page]);
    const excerpts = seen.get(locator) ?? new Set<string>();
    if (excerpts.has(citation.excerpt)) return;
    excerpts.add(citation.excerpt);
    seen.set(locator, excerpts);
    const revision = bySource.get(citation.id)?.revisions.find(r => r.id === citation.revision);
    if (!revision || !revision.text.includes(citation.excerpt)) return;
    if (citation.page !== undefined && !revision.extraction?.pages?.some(page =>
      page.number === citation.page && page.text.includes(citation.excerpt))) return;
    sources.push(citation);
  }
  for (const { q } of matches) add(q.source);
  for (const source of w.sources) {
    if (!pattern.test(source.title)) continue;
    const current = source.revisions.find(r => r.id === source.current);
    if (current?.text) add({ id: source.id, title: source.title, revision: current.id, excerpt: current.text });
  }
  return { matches, sources, map: chapterObjectives(w, chapter, matches),
    collectionCount: new Set(matches.map(p => p.collectionId)).size };
}

// Avoid embedding whole chapter excerpts in every link. Source revisions are immutable;
// bind the question demand, source identity and explanations that a reviewer inspected.
export function objectiveFingerprint(q: ChoiceItem) {
  return JSON.stringify([demand(q), q.source.id, q.source.revision, q.source.page, q.explanation, q.options.map((o) => [o.id, o.rationale]), q.rows?.map((r) => [r.id, r.rationale])]);
}
export function objectiveLinkState(p: Placed, objective: ChapterObjective, sourceId: string, revision: string): "current" | "stale" | "none" {
  const link = p.q.meta?.objectiveLinks?.find((x) => x.sourceId === sourceId && x.objectiveId === objective.id);
  if (!link) return "none";
  return link.revision === revision && link.objectiveText === objective.text && link.questionFingerprint === objectiveFingerprint(p.q) ? "current" : "stale";
}
export function reviewedObjectiveLink(p: Placed, objective: ChapterObjective, sourceId: string, revision: string) {
  if (objective.kind !== "knowledge") throw new Error("Physical skills require observed performance.");
  return { sourceId, revision, objectiveId: objective.id, objectiveText: objective.text, questionFingerprint: objectiveFingerprint(p.q) };
}
