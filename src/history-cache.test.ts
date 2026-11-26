import { describe, expect, it } from 'vitest';
import { blank } from './model';
import { newItem, type ChoiceAttempt } from './assessment';
import { domainCollectionTitle, quizRunLookup, runLines } from './emt';
import { matchesPracticeHistory, practiceProgress } from './quiz-history';

function fixture() {
  const q = { ...newItem({id:'s',revision:'r',title:'Synthetic',excerpt:'Synthetic'}),id:'q',prompt:'Synthetic stem', options:[{id:'a',text:'Alpha',rationale:'Reason'},{id:'b',text:'Beta',rationale:'Reason'}],key:['a'] };
  const r = {id:'run',title:'Run',collectionId:'c',mode:'practice' as const,items:[q],responses:{q:['a']},events:[],started:0,attemptIds:[]};
  let reads = 0;
  const attempt = (id: string, time: number, correct: boolean): ChoiceAttempt => ({id,runId:r.id,collectionId:'c',get snapshot(){reads++;return q;},response:['a'],correct,time,assistance:'none',eventIds:[]});
  const w = {...blank(),questionAttempts:[attempt('first',10,false),attempt('tie',10,true)],questionCollections:[{id:'c',title:domainCollectionTitle('operations'),items:[q],updated:0}]};
  return {w,q,r,attempt,reads:()=>reads};
}
describe('source-array history caches', () => {
  it('reuses both indexes across unrelated workspace snapshots and keeps independent tie semantics', () => {
    const {w,q,r,reads} = fixture();
    const lookup = quizRunLookup(w,r.id);
    expect(runLines(w,r)[0].attemptId).toBe('first');
    expect(matchesPracticeHistory(w,q,'correct')).toBe(true);
    const count = reads();
    for(let i=0;i<50;i++) {
      const next = {...w,updated:i};
      expect(quizRunLookup(next,r.id).attempts).toBe(lookup.attempts);
      expect(quizRunLookup(next,r.id).live).toBe(lookup.live);
      expect(practiceProgress(next,[{q}])).toMatchObject({attempts:2,correct:1,latestCorrect:1});
    }
    expect(reads()).toBe(count);
  });
  it('invalidates collection identity separately, including changed live stars and domain, without rescanning attempts', () => {
    const {w,q,r,reads} = fixture();
    const old = quizRunLookup(w,r.id);
    matchesPracticeHistory(w,q,'seen');
    const count = reads();
    const starred = {...q,meta:{...q.meta,starred:true}};
    const next = {...w,questionCollections:[{...w.questionCollections[0],title:domainCollectionTitle('primary-assessment'),items:[starred]}]};
    const lookup = quizRunLookup(next,r.id);
    expect(lookup.attempts).toBe(old.attempts);
    expect(lookup.live.get(q.id)).toBe(starred);
    expect(old.live.get(q.id)).toBe(q);
    expect(runLines(next,r)[0].domain).toBe('primary-assessment');
    expect(matchesPracticeHistory(next,q,'correct')).toBe(true);
    expect(reads()).toBe(count);
  });
  it('refreshes replaced and appended history, respects latest demand, and detects collection length changes', () => {
    const {w,q,r,attempt} = fixture();
    const old = quizRunLookup(w,r.id);
    expect(matchesPracticeHistory(w,q,'correct')).toBe(true);
    const next = {...w,questionAttempts:[attempt('earlier',1,true),attempt('latest',20,false)]};
    expect(runLines(next,r)[0].attemptId).toBe('earlier');
    expect(matchesPracticeHistory(next,q,'missed')).toBe(true);
    expect(matchesPracticeHistory(next,{...q,prompt:'Changed demand'},'new')).toBe(true);
    expect(quizRunLookup(next,r.id).live).toBe(old.live);
    w.questionAttempts.push(attempt('appended',30,false));
    expect(matchesPracticeHistory({...w},q,'missed')).toBe(true);
    expect(practiceProgress(w,[{q}]).attempts).toBe(3);
    expect(quizRunLookup(w,r.id).attempts).not.toBe(old.attempts);
    w.questionCollections.push({id:'second',title:'Extra',items:[{...q,id:'extra'}],updated:0});
    expect(quizRunLookup({...w},r.id).live.has('extra')).toBe(true);
    expect(old.live.has('extra')).toBe(false);
  });
});
