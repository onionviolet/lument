import { describe, expect, it } from 'vitest';
import { blank } from './model';
import { newItem, type AssessmentRun, type ChoiceAttempt } from './assessment';
import { quizReviewSelection } from './QuizRunner';
const source={id:'s',revision:'r',title:'Frozen source',excerpt:'Synthetic'};
function fixture(){
 const items=Array.from({length:25},(_,i)=>({...newItem(source),id:`q${i}`,prompt:`Synthetic ${i}`,meta:{starred:i%2===1}}));
 const run:AssessmentRun={id:'run',title:'Synthetic',collectionId:'c',mode:'test',items,responses:Object.fromEntries(items.map(q=>[q.id,['a']])),events:[],started:1,submitted:2,attemptIds:[]};
 const questionAttempts:ChoiceAttempt[]=items.map((q,i)=>({id:`a${i}`,runId:run.id,collectionId:'c',snapshot:q,response:['a'],correct:i%2===0,time:2,assistance:'none',eventIds:[]}));
 return {run,w:{...blank(),questionAttempts,questionCollections:[{id:'c',title:'Frozen',items,updated:1}]}};
}
describe('citation result-view restoration',()=>{
 it('resolves the cited item against filtered indexes rather than original question positions',()=>{
  const {w,run}=fixture();
  expect(quizReviewSelection(w,run,'q23',{topic:'source:s:r',filter:'missed',grouping:'topic',page:1})).toEqual({topic:'source:s:r',filter:'missed',grouping:'topic',page:1});
  expect(quizReviewSelection(w,run,'q23')).toEqual({topic:'all',filter:'all',grouping:'topic',page:2});
 });
 it('falls back to the target original page if scope, star or latest rubric result no longer matches',()=>{
  const {w,run}=fixture();
  const view={topic:'source:s:r',filter:'starred',grouping:'topic' as const,page:1};
  expect(quizReviewSelection(w,run,'q23',view).page).toBe(1);
  const unstarred={...w,questionCollections:[{...w.questionCollections[0],items:w.questionCollections[0].items.map(q=>({...q,meta:{starred:false}}))}]};
  expect(quizReviewSelection(unstarred,run,'q23',view)).toMatchObject({topic:'all',filter:'all',page:2});
  expect(quizReviewSelection(w,run,'q23',{...view,topic:'missing-scope'})).toMatchObject({topic:'all',filter:'all',page:2});
  expect(quizReviewSelection(w,run,'q23',{...view,filter:'pending'})).toMatchObject({topic:'all',filter:'all',page:2});
  expect(quizReviewSelection(w,run,'q23',{...view,filter:'unknown-filter'})).toMatchObject({topic:'all',filter:'all',page:2});
 });
});
