import { describe, it, expect } from 'vitest';
import { blank } from './model';
import { newItem, validateItem, gradeChoice, recordSourceReview, saveCollection, startRun, answerRun, submitRun, disclose, demand } from './assessment';
import { exportBackup, readBackup, needsModel2 } from './backup';
import { merge } from './storage';
import { buildMock } from './emt';
const source = {id:'s',revision:'r',title:'Synthetic classification source',excerpt:'SYNTHETIC: circles and triangles.'};
const make = () => ({...newItem(source), id:'sort', prompt:'SYNTHETIC sort shapes',format:'category-sort' as const,rule:'exact-table-v1' as const,
 options:[{id:'round',text:'Round',rationale:'Synthetic category.'},{id:'angular',text:'Angular',rationale:'Synthetic category.'}],
 rows:[{id:'circle',text:'Circle token',rationale:'Round: no corners. Angular is wrong because a circle has no corners.'},{id:'triangle',text:'Triangle token',rationale:'Angular: three corners. Round is wrong because a triangle has corners.'}],
 key:['circle=round','triangle=angular'],explanation:'Synthetic shape classification.',meta:{status:'draft' as const,keyOrigin:'agent' as const}});
const workspace = () => {
 const w=blank();w.sources=[{id:'s',title:source.title,location:'synthetic',author:'fixture',kind:'text',current:'r',missing:false,revisions:[{id:'r',text:source.excerpt,original:source.excerpt,name:'synthetic.txt',created:1,modified:1}]}];
 return saveCollection(w,{id:'c',title:'Synthetic category sorting',items:[recordSourceReview(make(),'Synthetic reviewer','2026-10-26','Synthetic source and every placement checked.')],updated:1});
};
describe('category sorting contract',()=>{
 it('scores mappings independent of order and rejects missing, wrong, duplicate or invalid placements',()=>{
  const q=make();expect(gradeChoice(q,[...q.key].reverse())).toBe(true);
  expect(gradeChoice(q,[])).toBe(false);expect(gradeChoice(q,['circle=round'])).toBe(false);
  expect(gradeChoice(q,['circle=angular','triangle=angular'])).toBe(false);
  for(const r of [['circle=round','circle=angular'],['circle=round','circle=round'],['alien=round'],['circle=unknown']])expect(()=>gradeChoice(q,r)).toThrow();
  expect(()=>gradeChoice(q,null as any)).toThrow(/list/);
 });
 it('requires complete unique keys, stable unambiguous IDs, distinct tokens and explanations',()=>{
  for(const edit of [(q:any)=>q.key.pop(),(q:any)=>q.key.push('circle=angular'),(q:any)=>q.rows[0].rationale='',(q:any)=>q.rows[0].id='circle=bad',(q:any)=>q.rows[1].text=q.rows[0].text]){
   const q=make();edit(q);expect(()=>validateItem(q)).toThrow();
  }
 });
 it('binds categories, tokens, key and feedback to review, while preserving old table demand',()=>{
  const q=recordSourceReview(make(),'Reviewer','2026-10-26','Synthetic');
  for(const change of [(x:any)=>x.rows[0].rationale+=' changed',(x:any)=>x.options[0].text+=' changed',(x:any)=>x.key.reverse() && (x.key=['circle=angular','triangle=round'])]){
   const x=structuredClone(q);change(x);expect(()=>validateItem(x)).toThrow(/stale/);
  }
  const table={...make(),format:'options-table' as const};expect(demand(table)).not.toBe(demand(make()));
 });
 it('preserves partial answers and frozen graded snapshots through backup and forbids test disclosures',async()=>{
  let w=workspace(),c=w.questionCollections![0];w=startRun(w,c,'test',c.items,3600,1000);const id=w.assessmentRuns!.at(-1)!.id;
  w=answerRun(w,id,'sort',['circle=angular'],1100);expect(()=>disclose(w,id,'sort','feedback',1200)).toThrow(/unfinished test/);
  const b=await exportBackup(w,async()=>undefined);expect(b.missing).toEqual([]);const restored=(await readBackup(b.blob)).workspace;expect(restored).toEqual(w);expect(needsModel2(w)).toBe(true);
  let done=answerRun(restored,id,'sort',['circle=angular','triangle=angular'],1300);done=submitRun(done,id,1400);expect(done.assessmentRuns!.at(-1)!.score).toBe(0);
  expect(done.questionAttempts!.at(-1)!.snapshot.rows![0].rationale).toContain('Angular is wrong');
  expect(()=>merge(restored,w)).toThrow(/overlap/i);
  done=structuredClone(done);const snapshot=structuredClone(done.questionAttempts);done.questionCollections![0].items[0].rows![0].text='New content';expect(done.questionAttempts).toEqual(snapshot);
 });
 it('uses the five official EMT formats in a mock rather than treating legacy ordering as categorization',()=>{
  const w=workspace(),q=w.questionCollections![0].items[0];
  q.meta={...q.meta,target:'nremt',jurisdiction:'national',nremtDomain:'treatment-transport'};
  const legacy={...make(),id:'legacy',format:'ordering' as const,rule:'exact-sequence-v1' as const,rows:undefined,key:['round','angular'],meta:{status:'reviewed' as const,target:'nremt' as const,nremtDomain:'treatment-transport' as const}};
  w.questionCollections![0].items.push(legacy);
  const result=buildMock(w,70,()=>0.5);expect(result.items.map(x=>x.q.id)).toContain('sort');expect(result.items.map(x=>x.q.id)).not.toContain('legacy');
 });
 it('records practice disclosure with token explanations rather than empty option-ID matches',()=>{
  let w=workspace(),c=w.questionCollections![0];w=startRun(w,c,'practice',c.items,undefined,1000);const id=w.assessmentRuns!.at(-1)!.id;
  w=disclose(w,id,'sort','feedback',1100);expect(w.assessmentRuns!.at(-1)!.events.at(-1)!.text).toContain('Angular is wrong');
 });
});
