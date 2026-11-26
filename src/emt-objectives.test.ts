import { describe, expect, it } from 'vitest';
import { chapterPracticeMaterials, extractObjectives, objectiveCandidates, objectiveLinkState, reviewedObjectiveLink } from './emt-objectives';
import { newItem, saveCollection, setItemMeta } from './assessment';
import { blank } from './model';
import { exportBackup, readBackup } from './backup';
import { validate } from './storage';
import { lintItems, place } from './emt';
describe('course objective extraction and candidate search', () => {
  it('extracts separate knowledge and skills and stops before teaching notes', () => {
    const source = 'Knowledge Objectives\n\n1.Explain internal bleeding signs.\n\n2.Describe circulation.\n\nSkills Objectives\n\n1.Demonstrate bleeding control.\n\nReadings and Preparation\n\nExplain something unrelated.';
    const out = extractObjectives(source);
    expect(out.map((x) => x.kind)).toEqual(['knowledge', 'knowledge', 'skill']);
    expect(out[0].text).toBe('Explain internal bleeding signs.');
    expect(out[2].text).not.toContain('unrelated');
  });
  it('handles unnumbered objectives and fails closed if headings are missing', () => {
    expect(extractObjectives('Knowledge Objectives\n\nDescribe airway obstruction.\n\nSkills Objectives\n\nThere are no skills objectives for this chapter.\n\nReadings and Preparation\n\nOther').length).toBe(1);
    expect(extractObjectives('Other document text')).toEqual([]);
  });
  it('persists learner-reviewed links and marks source or question changes stale', async () => {
    const w = blank();
    w.sources = [{ id:'s', title:'Source', location:'', author:'', kind:'text', current:'r', missing:false, revisions:[{id:'r',text:'Text',original:'Text',name:'source',created:1,modified:1}] }];
    const q = { ...newItem({ id:'s', revision:'r', title:'Source', excerpt:'Text' }), prompt:'How does internal bleeding present?' };
    q.options = [{id:'a',text:'First',rationale:'Reason'}, {id:'b',text:'Second',rationale:'Reason'}]; q.key=['a'];
    const saved = saveCollection(w, { id:'c', title:'Collection', items:[q], updated:1 });
    const objective = { id:'knowledge-1', kind:'knowledge' as const, text:'Explain internal bleeding signs' };
    const p = place(q, {id:'c',title:'Collection'});
    const linked = setItemMeta(saved, q.id, {objectiveLinks:[reviewedObjectiveLink(p,objective,'outline','v1')]});
    const back = await readBackup((await exportBackup(linked, async()=>undefined)).blob);
    expect(back.version).toBe(4);
    expect(() => validate({format:'lumen-backup', version:4, workspace:linked}, {version:3})).toThrow();
    const restored = back.workspace;
    const placed = place(restored.questionCollections![0].items[0], {id:'c',title:'Collection'});
    expect(objectiveLinkState(placed, objective, 'outline', 'v1')).toBe('current');
    expect(objectiveLinkState(placed, objective, 'outline', 'v2')).toBe('stale');
    expect(objectiveLinkState(placed, {...objective,text:'Different'}, 'outline', 'v1')).toBe('stale');
    placed.q.prompt += ' changed';
    expect(objectiveLinkState(placed, objective, 'outline', 'v1')).toBe('stale');
    expect(() => reviewedObjectiveLink(placed, {...objective,kind:'skill'}, 'outline', 'v1')).toThrow();
  });
  it('flags model self-revision as an advisory, not a review or correctness verdict', () => {
    const q = { ...newItem({ id:'s',revision:'r',title:'Source',excerpt:'Text' }), prompt:'Choose a shape', explanation:"Let's replace this token with another." };
    expect(lintItems([q]).some((finding) => finding.code === 'self-revision')).toBe(true);
  });
  it('flags build-list directions that contradict its required unused distractor', () => {
    const q = { ...newItem({ id:'s',revision:'r',title:'Source',excerpt:'Text' }), prompt:'Include all provided steps in the correct order', format:'build-list' as const, rule:'exact-sequence-v1' as const };
    expect(lintItems([q]).some((finding) => finding.code === 'build-list-instruction')).toBe(true);
  });
  it('shows only lexical candidates and never offers physical skills as question coverage', () => {
    const q = { ...newItem({ id:'s', revision:'r', title:'Source', excerpt:'Text' }), prompt:'How does internal bleeding present?' };
    const item = place(q, { id:'c', title:'Collection' });
    expect(objectiveCandidates({id:'x',kind:'knowledge',text:'Explain internal bleeding signs'}, [item])).toHaveLength(1);
    expect(objectiveCandidates({id:'x',kind:'skill',text:'Demonstrate internal bleeding control'}, [item])).toHaveLength(0);
  });
});

it("keeps distinct pages for a repeated excerpt and excludes a wrong page or a different chapter", () => {
  const w = blank();
  const text = "The same passage";
  const citation = { id: "s", revision: "r", title: "Chapter 11 pages", excerpt: text };
  w.sources = [{ id: "s", title: citation.title, location: "", author: "", kind: "text", current: "r", missing: false,
    revisions: [{ id: "r", text, original: text, name: "pages", created: 1, modified: 1,
      extraction: { adapter: "pdfjs", version: "synthetic", warnings: [], pages: [1, 2].map(number => ({ number, text })) } }] }];
  const items = [2, 1, 2, 3].map((page, i) => ({ ...newItem({ ...citation, page }), id: "q" + i, meta: { aaosChapter: 1 } }));
  w.questionCollections = [{ id: "c", title: "Chapter questions", items, updated: 1 }];
  const material = chapterPracticeMaterials(w, 1);
  expect(material.collectionCount).toBe(1);
  expect(material.sources.map(source => source.page)).toEqual([2, 1]);
  expect(chapterPracticeMaterials(w, 11).sources).toEqual([citation]);
});
