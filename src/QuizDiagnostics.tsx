import { useState } from "react";
import { DOMAIN_LABEL, type RunLine } from "./emt";
import { objectiveFingerprint } from "./emt-objectives";
import type { ChoiceItem } from "./assessment";

// Use saved item metadata, never a live collection's name or revised question.
export function savedQuizTopic(item: ChoiceItem) {
  if (item.meta?.nremtDomain) return { id: `domain:${item.meta.nremtDomain}`, label: DOMAIN_LABEL[item.meta.nremtDomain] };
  if (item.meta?.aaosChapter) return { id: `chapter:${item.meta.aaosChapter}`, label: `AAOS chapter ${item.meta.aaosChapter}` };
  // Preserve existing simple IDs and keep literal percent escapes and separators distinct.
  const component = (id: string) => id.replaceAll("%", "%25").replaceAll(":", "%3A");
  return { id: `source:${component(item.source.id)}:${component(item.source.revision)}`, label: item.source.title };
}

export function savedQuizObjectives(item: ChoiceItem) {
  const links = item.meta?.objectiveLinks ?? [];
  const groups = new Map<string, { id: string; label: string }>();
  let stale = false;
  const fingerprint = links.length ? objectiveFingerprint(item) : undefined;
  for (const link of links) {
    if (!link.objectiveText.trim() || !link.sourceId || !link.revision || fingerprint !== link.questionFingerprint) {
      stale = true;
      continue;
    }
    const id = `objective:${JSON.stringify([link.sourceId, link.revision, link.objectiveId, link.objectiveText])}`;
    groups.set(id, { id, label: `${link.objectiveText} · saved revision ${link.revision}` });
  }
  if (!links.length) groups.set("objectives:unlinked", { id: "objectives:unlinked", label: "No saved objective link" });
  if (stale) groups.set("objectives:stale", { id: "objectives:stale", label: "Stale saved objective links" });
  return [...groups.values()];
}

export type DiagnosticGrouping = "topic" | "objective" | "assignment";

function savedAssignment(item: ChoiceItem, names?: ReadonlyMap<string, string>) {
  if (!item.objectiveId) return { id: "assignment:none", label: "No assigned course objective" };
  return {
    id: `assignment:id:${item.objectiveId}`,
    label: names?.get(item.objectiveId) ?? `Saved objective ID: ${item.objectiveId}`,
  };
}

export function assignmentNames(choices: readonly { id: string; label: string }[]) {
  const names = new Map<string, string>();
  for (const choice of choices) {
    if (names.has(choice.id)) names.set(choice.id, `Shared objective ID: ${choice.id}`);
    else names.set(choice.id, choice.label);
  }
  return names;
}

export function matchesQuizDiagnostic(item: ChoiceItem, id: string) {
  if (id === "all") return true;
  if (id.startsWith("assignment:")) return savedAssignment(item).id === id;
  if (id.startsWith("objective:") || id.startsWith("objectives:"))
    return savedQuizObjectives(item).some(group => group.id === id);
  return savedQuizTopic(item).id === id;
}

export function quizDiagnostics(lines: RunLine[], grouping: DiagnosticGrouping = "topic", names?: ReadonlyMap<string, string>) {
  const groups = new Map<string, { id: string; label: string; correct: number; missed: number; unanswered: number; pending: number; total: number }>();
  for (const line of lines) {
    const memberships = grouping === "objective" ? savedQuizObjectives(line.q) :
      [grouping === "assignment" ? savedAssignment(line.q, names) : savedQuizTopic(line.q)];
    for (const topic of memberships) {
      const group = groups.get(topic.id) ?? { ...topic, correct: 0, missed: 0, unanswered: 0, pending: 0, total: 0 };
      group.total++;
      if (line.pending) group.pending++;
      else if (line.correct) group.correct++;
      else {
        group.missed++;
        if (!line.answered) group.unanswered++;
      }
      groups.set(topic.id, group);
    }
  }
  return [...groups.values()];
}

export default function QuizDiagnostics({ lines, review, grouping: selectedGrouping, onGroupingChange, names }: { names?: ReadonlyMap<string, string>; lines: RunLine[]; review: (topic: string, missed: boolean) => void; grouping?: DiagnosticGrouping; onGroupingChange?: (grouping: DiagnosticGrouping) => void }) {
  const [localGrouping, setLocalGrouping] = useState<DiagnosticGrouping>("topic");
  const grouping = selectedGrouping ?? localGrouping;
  const setGrouping = onGroupingChange ?? setLocalGrouping;
  const hasObjectives = lines.some(line => savedQuizObjectives(line.q).some(group => group.id.startsWith("objective:")));
  const hasAssignments = lines.some(line => !!line.q.objectiveId);
  const mode = (grouping === "assignment" && hasAssignments) || (grouping === "objective" && hasObjectives) ? grouping : "topic";
  const groups = quizDiagnostics(lines, mode, names);
  const heading = mode === "assignment" ? "Assigned course objective" : mode === "objective" ? "Saved learning objective" : "Saved topic or source";
  return <>
    {(hasObjectives || hasAssignments) && <label>Diagnostic grouping<select aria-label="Diagnostic grouping" value={mode} onChange={e => setGrouping(e.target.value as DiagnosticGrouping)}>
      <option value="topic">By topic or source</option>{hasObjectives && <option value="objective">By learning objective</option>}
      {hasAssignments && <option value="assignment">By assigned course objective</option>}
    </select></label>}
    <div className="quiz-table-wrap" role="region" aria-label={`Results by ${heading.toLowerCase()}`} tabIndex={0}>
    <table className="quiz-table quiz-diagnostics">
      <caption>{mode === "assignment" ? "By assigned course objective" : mode === "objective" ? "By learning objective" : lines.some((line) => !!line.q.meta?.nremtDomain) ? "By domain" : "By topic or source"}</caption>
      <thead><tr>
        <th scope="col">{heading}</th><th scope="col">Correct</th><th scope="col">Missed or unchecked</th>
        <th scope="col">Awaiting mark</th><th scope="col">Total</th><th scope="col">Review</th>
      </tr></thead>
      <tbody>{groups.map((group) => <tr key={group.id}>
        <th scope="row">{group.label}</th><td data-label="Correct">{group.correct}</td><td data-label="Missed">{group.missed}
          {group.unanswered > 0 && <span className="muted small"> · {group.unanswered} unanswered</span>}
        </td><td data-label="Awaiting mark">{group.pending}</td><td data-label="Total">{group.total}</td>
        <td><div className="row wrap">
          <button onClick={() => review(group.id, false)} aria-label={`Review all answers for ${group.label}`}>All answers</button>
          <button disabled={!group.missed} onClick={() => review(group.id, true)} aria-label={`Review missed answers for ${group.label}`}>Missed ({group.missed})</button>
        </div></td>
      </tr>)}</tbody>
    </table>
    </div>
    <p className="muted small">{mode === "assignment" ? "Groups follow the objective ID saved with each question. Names come from the current course library. Each question counts in one row." : mode === "objective" ? "Uses reviewed links matching the saved question, not live course labels. Each question counts once in each linked objective, so rows overlap and totals must not be added. Questions with stale links also appear in the stale row. These are counts for this sitting, not proficiency estimates." : "Grouped by the question's saved domain, chapter or source revision."} Unanswered questions count as missed; awaiting rubric marks are separate. Total includes awaiting marks; correct plus missed is the scored or unchecked denominator.</p>
  </>;
}
