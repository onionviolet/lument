import { expect, it } from "vitest";
import { demo } from "./demo";
import { deckGroup, compareDeckTitles } from "./deck-groups";
it("groups existing explicit prefixes without changing records, with numeric chapter ordering", () => {
 const w = demo(), before = JSON.stringify(w);
 expect(deckGroup(w, 'EMT | JBL chapter 02 | Reviewed case questions')).toEqual({subject:'EMT',section:'Chapter practice'});
 expect(deckGroup(w, 'EMT NREMT | Primary Assessment')).toEqual({subject:'EMT',section:'Exam practice'});
 expect(deckGroup(w, 'CS | Cumulative')).toEqual({subject:'Computer Science',section:'Problem sets'});
 expect(deckGroup(w, 'Unassigned')).toEqual({subject:'Other decks',section:'Problem sets'});
 expect(deckGroup(w, 'Example', undefined, [], undefined, true).subject).toBe('Samples');
 expect([{title:'Chapter 20'}, {title:'Chapter 2'}].sort(compareDeckTitles)[0].title).toBe('Chapter 2');
 expect(JSON.stringify(w)).toBe(before);
});
it("uses explicit course objectives before a title prefix", () => {
 const w = demo(); const c = w.courses[0];
 expect(deckGroup(w, 'CS | Misleading title', c.objectives[0].setId).subject).toBe(c.subject);
});
