import type { Workspace } from "./model";

// Display grouping only. It never changes record identity or course membership.
export function deckGroup(w: Workspace, title: string, setId?: string, objectiveIds: string[] = [], folderId?: string, sample = false) {
  if (sample) return { subject: "Samples", section: "Example decks" };
  const courses = w.courses.filter((course) =>
    (setId && course.studySetIds?.includes(setId)) ||
    course.objectives.some((objective) => (setId && objective.setId === setId) || objectiveIds.includes(objective.id)));
  const prefix = title.split('|')[0].trim();
  const subject = courses.length === 1 ? (courses[0].subject || courses[0].title)
    : /^EMT(?:\s+NREMT)?$/i.test(prefix) ? "EMT"
    : /^CS(?:CI)?(?:\s*I|\s*1100)?$/i.test(prefix) ? "Computer Science"
    : w.folders.find(f => f.id === folderId)?.title || (title.includes('|') ? prefix : "Other decks");
  const section = /\bJBL\s+chapter\s+\d+/i.test(title) ? "Chapter practice"
    : /\bNREMT\b/i.test(title) ? "Exam practice"
    : setId ? "Flashcards" : "Problem sets";
  return { subject, section };
}
export const compareDeckTitles = (a: { title: string }, b: { title: string }) => a.title.localeCompare(b.title, undefined, { numeric: true, sensitivity: "base" });
