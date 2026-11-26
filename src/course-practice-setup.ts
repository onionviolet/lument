import type { Workspace } from "./model";
import { keepCases, type Placed } from "./emt";
import type { PracticeSelection } from "./quiz-practice";

export interface CoursePracticeSetup { objective: string; history: PracticeSelection["history"]; length: string; shuffle: boolean }
export const defaultCoursePracticeSetup: CoursePracticeSetup = { objective: "", history: "any", length: "all", shuffle: false };
export function validCoursePracticeLength(value: string) { return value === "all" || (/^[1-9][0-9]{0,3}$/.test(value) && Number(value) <= 1000); }
const key = (id: string) => `lumen.course-practice.setup.v1:${id}`;
export function readCoursePracticeSetup(id: string): CoursePracticeSetup {
  try {
    const value = JSON.parse(sessionStorage.getItem(key(id)) || "null");
    if (!value || typeof value !== "object") return { ...defaultCoursePracticeSetup };
    return { objective: typeof value.objective === "string" ? value.objective : "",
      history: ["any", "new", "seen", "missed", "correct"].includes(value.history) ? value.history : "any",
      length: typeof value.length === "string" && validCoursePracticeLength(value.length) ? value.length : "all", shuffle: value.shuffle === true };
  } catch { return { ...defaultCoursePracticeSetup }; }
}
export function saveCoursePracticeSetup(id: string, setup: CoursePracticeSetup) {
  try { sessionStorage.setItem(key(id), JSON.stringify(setup)); } catch { /* Setup still works in this view. */ }
}
// Limit the ordered matches, retaining any matched siblings of selected cases.
// Never expand into unreviewed questions or questions outside the history filter.
export function courseSessionItems(w: Workspace, matches: Placed[], length: string, shuffle = false, rng = Math.random) {
  if (!validCoursePracticeLength(length)) return [];
  const first = length === "all" ? matches : matches.slice(0, Number(length));
  const cases = new Set(first.filter(p => p.q.case).map(p => JSON.stringify([p.collectionId, p.q.case!.id])));
  const ids = new Set(first.map(p => p.q.id));
  const items = matches.filter(p => ids.has(p.q.id) || (p.q.case && cases.has(JSON.stringify([p.collectionId, p.q.case.id]))));
  if (shuffle) for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [items[i], items[j]] = [items[j], items[i]];
  }
  return keepCases(w, items);
}
