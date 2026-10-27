import {expect,it} from 'vitest';
import {blank,newSet,newCard} from './model';
import {optionalJblCleanup,csRubricCleanup} from './optional-jbl-cleanup';
it('removes only unstarted generated entries, removes paragraph decks and preserves every history/source record',()=>{
 const w=blank(), s={...newSet('Rubrics'),id:'jb12-ch20:written-set'};
 const course={id:'jb12-ch20:written-course',title:'EMT | JBL chapter 20 | Written case review',subject:'EMT',description:'optional',objectives:[{id:'o',title:'written',sourceId:'source',setId:s.id,introduced:false,studied:false,activity:{id:'a',title:'written',kind:'argument' as const,prompt:'Explain',answer:'',explanation:'rubric',hint:'hint',sourceId:'source'}}]};
 w.sets.push(s);w.courses.push(course);const original=structuredClone(w),result=optionalJblCleanup(w);
 expect(w).toEqual(original);expect(result.courses).toBe(1);expect(result.workspace.courses).toHaveLength(w.courses.length-1);
 expect(result.workspace.sets.find(x=>x.id===s.id)).toBeUndefined();
 expect(result.workspace.notes.find(n=>n.id==='emt:exam-focus-20261026')).toBeDefined();
 for(const k of ['sources','sessions','reviews','evidence','questionCollections','assessmentRuns','questionAttempts','preferences','ai'] as const)expect(result.workspace[k]).toEqual(w[k]);
 course.objectives[0].studied=true;expect(optionalJblCleanup(w).courses).toBe(0);course.objectives[0].studied=false;
 w.evidence.push({id:'e',courseId:course.id,objectiveId:'o',response:'saved answer',time:1,correct:null,feedback:'pending'});expect(optionalJblCleanup(w).courses).toBe(0);
});

it('moves the exact CS rubric text into reference prose without changing coding activities or short cards',()=>{
 const w=blank();const set={...newSet('CS | Written explanation and code construction'),id:'cs-written-20261025:set',cards:[{...newCard(),id:'rubric',term:'Explain a loop',definition:'Exact original rubric with useful guidance.',notes:'',tags:'',starred:false,revision:1}]};w.sets.push(set);
 const result=csRubricCleanup(w);expect(result.cards).toBe(1);expect(result.workspace.notes.at(-1)!.body).toContain(set.cards[0].definition);expect(result.workspace.sets.some(s=>s.id===set.id)).toBe(false);
 for(const k of ['courses','sources','sessions','evidence','reviews','questionCollections','preferences'] as const)expect(result.workspace[k]).toEqual(w[k]);
 expect(csRubricCleanup(result.workspace).workspace).toEqual(result.workspace);
});
