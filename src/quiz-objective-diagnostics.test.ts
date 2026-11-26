import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { createElement } from 'react';
import { newItem } from './assessment';
import { place, type RunLine } from './emt';
import { reviewedObjectiveLink } from './emt-objectives';
import QuizDiagnostics, { assignmentNames, quizDiagnostics, matchesQuizDiagnostic, savedQuizObjectives } from './QuizDiagnostics';
const base = {...newItem({id:'source',revision:'r1',title:'Frozen source',excerpt:'Synthetic passage'}),prompt:'Synthetic stem'};
const objective = (q: typeof base,id='one',revision='outline-r1') => reviewedObjectiveLink(place(q,{id:'c',title:'Saved'}),{id,kind:'knowledge',text:`Explain ${id}`},'outline',revision);
const linked = {...base,meta:{objectiveLinks:[objective(base),objective(base,'two')]}};
describe('frozen learning objective diagnostics',()=>{
 it('counts overlapping objectives once per question with scored, pending and unanswered denominators',()=>{
  const pending={...linked,id:'pending',meta:{objectiveLinks:[objective({...base,id:'pending'})]}};
  const lines:RunLine[]=[{q:linked,correct:true,answered:true},{q:linked,correct:false,answered:false},{q:pending,correct:false,answered:true,pending:true}];
  const groups=quizDiagnostics(lines,'objective');
  expect(groups[0]).toMatchObject({label:'Explain one · saved revision outline-r1',correct:1,missed:1,unanswered:1,pending:1,total:3});
  expect(groups[1]).toMatchObject({correct:1,missed:1,pending:0,total:2});
  expect(matchesQuizDiagnostic(pending,groups[0].id)).toBe(true);
  expect(matchesQuizDiagnostic(pending,groups[1].id)).toBe(false);
 });
 it('separates unlinked and stale snapshots and keeps saved revisions distinct',()=>{
  const stale={...linked,prompt:'Changed stem'};
  const revision={...base,meta:{objectiveLinks:[objective(base,'one','outline-r2')]}};
  const groups=quizDiagnostics([base,stale,linked,revision].map(q=>({q,correct:false,answered:true})),'objective');
  expect(groups.map(g=>g.id)).toContain('objectives:unlinked');
  expect(groups.map(g=>g.id)).toContain('objectives:stale');
  expect(groups.filter(g=>g.id.startsWith('objective:'))).toHaveLength(3);
  expect(matchesQuizDiagnostic(stale,'objectives:stale')).toBe(true);
  expect(matchesQuizDiagnostic(stale,savedQuizObjectives(linked)[0].id)).toBe(false);
  expect(quizDiagnostics([{q:linked,correct:true,answered:true}])[0].label).toBe('Frozen source');
 });
 it('offers objective grouping only with matching frozen links and leaves topic/source default',()=>{
  const html=(q:typeof base)=>renderToStaticMarkup(createElement(QuizDiagnostics,{lines:[{q,correct:true,answered:true}],review:()=>{}}));
  expect(html(linked)).toContain('Diagnostic grouping');
  expect(html(linked)).toContain('Results by saved topic or source');
  expect(html({...linked,prompt:'Stale'})).not.toContain('Diagnostic grouping');
  expect(html(base)).not.toContain('Diagnostic grouping');
 });
});

it("keeps source revisions distinct when source IDs, revisions or literal escapes share a separator", () => {
  const sources = [
    { id: "s:r", revision: "v" },
    { id: "s", revision: "r:v" },
    { id: "s%3Ar", revision: "v" },
  ];
  const lines = sources.map((source, i) => ({ q: { ...base, source: { ...base.source, ...source } }, correct: i === 0, answered: true }));
  const groups = quizDiagnostics(lines);
  expect(groups).toHaveLength(3);
  for (const [i, group] of groups.entries()) {
    expect(lines.filter(line => matchesQuizDiagnostic(line.q, group.id))).toEqual([lines[i]]);
  }
});
it("keeps historical course assignments separate from reviewed links across renamed or removed objectives", () => {
  const assigned = { ...base, objectiveId: "none" };
  const lines = [
    { q: assigned, correct: true, answered: true },
    { q: assigned, correct: false, answered: false },
    { q: assigned, correct: false, answered: true, pending: true },
    { q: linked, correct: false, answered: true },
  ];
  const id = "assignment:id:none";
  const choices = [{ id: "none", label: "Course · Renamed objective" }];
  expect(quizDiagnostics(lines, "assignment", assignmentNames(choices))).toMatchObject([
    { id, label: choices[0].label, correct: 1, missed: 1, unanswered: 1, pending: 1, total: 3 },
    { id: "assignment:none", total: 1 },
  ]);
  expect(quizDiagnostics(lines, "assignment")[0]).toMatchObject({ id, label: "Saved objective ID: none" });
  expect(assignmentNames([...choices, { id: "none", label: "Other objective" }]).get("none")).toBe("Shared objective ID: none");
  expect(matchesQuizDiagnostic(assigned, id)).toBe(true);
  expect(matchesQuizDiagnostic({ ...assigned, objectiveId: "replacement" }, id)).toBe(false);
  expect(savedQuizObjectives(assigned)[0].id).toBe("objectives:unlinked");
});
