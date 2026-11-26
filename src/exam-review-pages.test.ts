import { describe, expect, it } from 'vitest';
import { newItem, type AssessmentRun, type ChoiceItem } from './assessment';
import { examReviewQuestions } from './QuizRunner';
const source={id:'s',revision:'r',title:'Synthetic',excerpt:'Synthetic'};
function fixture(length=23):AssessmentRun {
 const base:ChoiceItem={...newItem(source),prompt:'Synthetic question',options:[{id:'a',text:'Alpha',rationale:'Reason'},{id:'b',text:'Beta',rationale:'Reason'}],key:['a']};
 const items=Array.from({length},(_,i)=>({...base,id:`q${i}`}));
 items[20]={...items[20],format:'matrix',rule:'matrix-number-v1',options:[{id:'value',text:'Synthetic matrix',rationale:'Synthetic label.'}],key:['2','2','1','0','0','1']};
 return{id:'run',title:'Synthetic',collectionId:'c',mode:'test',items,responses:{q1:['a'],q20:['1','','','']},flags:['q20','q22'],events:[],started:1,attemptIds:[]};
}
describe('pre-submit exam review pages',()=>{
 it('bounds rendered choices and retains original indexes and full statuses',()=>{
  const run=fixture(),before=structuredClone(run);
  const first=examReviewQuestions(run,'all',0),last=examReviewQuestions(run,'all',1);
  expect(first.visible).toHaveLength(20);expect(last.visible.map(q=>q.index)).toEqual([20,21,22]);
  expect(first.questions.filter(q=>q.status==='answered')).toHaveLength(1);
  expect(first.questions.filter(q=>q.status==='incomplete')).toHaveLength(1);
  expect(first.questions.filter(q=>q.status==='unanswered')).toHaveLength(21);
  expect(last.visible[0].status).toBe('incomplete');expect(run).toEqual(before);
 });
 it('paginates filtered positions and clamps empty or shorter groups without changing original numbering',()=>{
  const run=fixture();
  expect(examReviewQuestions(run,'flagged',99)).toMatchObject({first:0,visible:[{index:20},{index:22}]});
  expect(examReviewQuestions(run,'incomplete',0).visible.map(q=>q.index)).toEqual([20]);
  expect(examReviewQuestions(run,'unanswered',1).visible.map(q=>q.index)).toEqual([22]);
  expect(examReviewQuestions(run,'unknown',99)).toMatchObject({first:0,visible:[]});
 });
 it('keeps large150plus item exams bounded at20 and shows the complete last page',()=>{
  const run=fixture(153);
  expect(examReviewQuestions(run,'all',0).visible).toHaveLength(20);
  expect(examReviewQuestions(run,'all',999).visible.map(q=>q.index)).toEqual(Array.from({length:13},(_,i)=>140+i));
 });
});
