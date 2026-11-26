import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { createElement } from 'react';
import { blank } from './model';
import { newItem, type ChoiceItem, type ChoiceAttempt } from './assessment';
import { earlierChoices } from './earlier-choices';
import EarlierChoices from './EarlierChoices';
const source={id:'s',revision:'r',title:'Synthetic',excerpt:'Synthetic'};
const item:ChoiceItem={...newItem(source),id:'q',prompt:'Synthetic choose Alpha.',options:[{id:'a',text:'Alpha',rationale:'Reason'},{id:'b',text:'Beta',rationale:'Reason'},{id:'c',text:'Gamma',rationale:'Reason'}],key:['a']};
function attempt(id:string,time:number,response:string[],snapshot=item):ChoiceAttempt{return{id,runId:'run-'+id,collectionId:'c',snapshot,response,correct:false,time,assistance:'none',eventIds:[]};}
describe('your earlier choices',()=>{
 it('cuts off current/future records with stable ties even when history timestamps are unsorted',()=>{
  const w={...blank(),questionAttempts:[attempt('future-before',50,['c']),attempt('tied-before',20,['b']),attempt('current',20,['a']),attempt('tied-after',20,['c']),attempt('old-last',10,['a']),attempt('blank',5,[])]};
  expect(earlierChoices(w,item,'current')).toMatchObject({answered:2,blank:1,rows:[{id:'a',text:'Alpha',chosen:1},{id:'b',text:'Beta',chosen:1},{id:'c',text:'Gamma',chosen:0}]});
  expect(w.questionAttempts.map(a=>a.id)).toEqual(['future-before','tied-before','current','tied-after','old-last','blank']);
 });
 it('requires exact ID and scored demand while allowing metadata/source revision and option-order changes',()=>{
  const metadata={...item,revision:4,source:{...source,revision:'r2'},meta:{starred:true}};
  const w={...blank(),questionAttempts:[attempt('same',1,['a'],metadata),attempt('other-id',2,['b'],{...item,id:'different'}),attempt('changed-key',3,['b'],{...item,key:['b']}),attempt('changed-prompt',4,['b'],{...item,prompt:'Different'}),attempt('current',5,['b'])]};
  const reordered={...item,options:[...item.options].reverse()};
  expect(earlierChoices(w,reordered,'current')).toMatchObject({answered:1,rows:[{id:'c',chosen:0},{id:'b',chosen:0},{id:'a',chosen:1}]});
  expect(earlierChoices(w,{...item,calculator:'basic'},'current')).toBeUndefined();
 });
 it('counts a multi-select check once in its denominator and once for each selected option',()=>{
  const mr:ChoiceItem={...item,format:'multiple-response',key:['a','b']};
  const w={...blank(),questionAttempts:[attempt('first',1,['a','b'],mr),attempt('second',2,['b','c'],mr),attempt('blank',3,[],mr),attempt('current',4,['a'],mr)]};
  expect(earlierChoices(w,mr,'current')).toMatchObject({answered:2,blank:1,rows:[{chosen:1},{chosen:2},{chosen:1}]});
  const html=renderToStaticMarkup(createElement(EarlierChoices,{w,item:mr,attemptId:'current'}));
  expect(html).toContain('Your earlier choices');expect(html).toContain('row counts can add up to more than 2');expect(html).toContain('1 earlier blank submission is excluded');
  expect(html).not.toContain(' open');
 });
 it('stays absent without a checked anchor, for unsupported formats, or when earlier records only contain blanks',()=>{
  const w={...blank(),questionAttempts:[attempt('blank',1,[]),attempt('current',2,['a'])]};
  expect(earlierChoices(w,item)).toBeUndefined();expect(earlierChoices(w,item,'missing')).toBeUndefined();expect(earlierChoices(w,item,'current')).toBeUndefined();
  expect(earlierChoices(w,{...item,format:'numeric'},'current')).toBeUndefined();
  expect(renderToStaticMarkup(createElement(EarlierChoices,{w,item,attemptId:'current'}))).toBe('');
 });
 it('compares only consecutive answered misses with original sources, assistance and stable chronology',()=>{
  const old={...item,source:{...source,revision:'old-revision'}};
  const prior={...attempt('prior',20,['b'],old),assistance:'assisted' as const};
  const current={...attempt('current',30,['c']),assistance:'unknown' as const};
  const w={...blank(),questionAttempts:[attempt('future',50,['a']),prior,attempt('blank-between',25,[]),current,attempt('same-time-later',30,['b'])]};
  const comparison=earlierChoices(w,item,'current')!.comparison!;
  expect(comparison.previous).toBe(prior);expect(comparison.current).toBe(current);
  expect(comparison.changes).toEqual([{id:'b',text:'Beta',change:'Removed'},{id:'c',text:'Gamma',change:'Added'}]);
  const html=renderToStaticMarkup(createElement(EarlierChoices,{w,item,attemptId:'current'}));
  expect(html).toContain('After help or earlier feedback');expect(html).toContain('Assistance unknown');expect(html).toContain('revision old-revision');expect(html).toContain('1970-01-01T00:00:00.020Z');expect(html).toContain('1970-01-01T00:00:00.030Z');
  const corrected={...w,questionAttempts:[{...prior,correct:true},current]};
  expect(earlierChoices(corrected,item,'current')!.comparison).toBeUndefined();
  expect(earlierChoices({...w,questionAttempts:[prior,{...current,correct:true}]},item,'current')!.comparison).toBeUndefined();
 });
 it('reports kept/added/removed multi-select choices and identical repeated selections',()=>{
  const mr:ChoiceItem={...item,format:'multiple-response',key:['a','b']};
  const w={...blank(),questionAttempts:[attempt('prior',1,['a','c'],mr),attempt('current',2,['b','c'],mr)]};
  expect(earlierChoices(w,mr,'current')!.comparison!.changes.map(c=>c.change)).toEqual(['Removed','Added','Kept selected']);
  expect(earlierChoices({...w,questionAttempts:[w.questionAttempts[0],attempt('current',2,['a','c'],mr)]},mr,'current')!.comparison!.sameSelections).toBe(true);
 });

});
