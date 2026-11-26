import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { createElement } from 'react';
import { blank } from './model';
import { newItem, type ChoiceItem, type ChoiceAttempt, type DomainId } from './assessment';
import EMTReportLead, { emtReportSummary } from './EMTReportLead';
const source={id:'s',revision:'r',title:'Synthetic',excerpt:'Synthetic'};
function question(id:string,domain:DomainId='operations'):ChoiceItem {
 return {...newItem(source),id,prompt:'Synthetic '+id,meta:{status:'reviewed',keyOrigin:'learner',nremtDomain:domain}};
}
function fixture(){const first=question('first'),second=question('second','primary-assessment');return {...blank(),questionCollections:[{id:'c',title:'Synthetic',items:[first,second],updated:1}]};}
const html=(w:ReturnType<typeof blank>,kind:'coverage'|'evidence')=>renderToStaticMarkup(createElement(EMTReportLead,{w,kind,choose:()=>{},manage:()=>{}}));
describe('learner EMT report entry',()=>{
 it('routes empty libraries to preparation and shows a first-question action for ready libraries without blank reports',()=>{
  expect(html(blank(),'evidence')).toContain('Prepare your EMT questions');
  expect(html(blank(),'coverage')).toContain('Create or review EMT questions');
  expect(html(fixture(),'evidence')).toContain('Choose reviewed EMT questions');
  expect(html(fixture(),'evidence')).not.toContain('<table');
  expect(html(fixture(),'coverage')).toContain('2 reviewed NREMT questions ready');
 });
 it('counts only questions the NREMT chooser can actually run',()=>{
  const w=fixture(),q=w.questionCollections[0].items[0];
  w.questionCollections[0].items.push({...q,id:'draft',meta:{...q.meta,status:'draft'}},{...q,id:'retired',meta:{...q.meta,status:'retired'}},{...q,id:'va',meta:{...q.meta,jurisdiction:'virginia'}},{...q,id:'final',meta:{...q.meta,target:'course-final'}},{...q,id:'untagged',meta:{status:'reviewed'}});
  expect(emtReportSummary(w).ready).toBe(2);
 });
 it('leads with own historical counts and selects a current missed topic without judging proficiency',()=>{
  const w=fixture(),[q,other]=w.questionCollections[0].items;
  w.questionAttempts=[q,other].map((snapshot,i):ChoiceAttempt=>({id:'a'+i,runId:'same-run',collectionId:'c',snapshot,response:['a'],correct:i===1,time:i,assistance:'none',eventIds:[]}));
  expect(emtReportSummary(w)).toMatchObject({ready:2,attempts:2,correct:1,seen:2,sittings:1});
  expect(emtReportSummary(w).topics[0]).toMatchObject({domain:'operations',missed:1});
  expect(html(w,'evidence')).toContain('1 of 2 checked responses correct');
  expect(html(w,'evidence')).toContain('Choose Operations questions');
  const changed={...w,questionCollections:[{...w.questionCollections[0],items:[{...q,prompt:'Changed answer demand'},other]}]};
  expect(emtReportSummary(changed).topics.every(t=>t.missed===0)).toBe(true);
 });
});
