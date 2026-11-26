import { describe, expect, it } from 'vitest';
import { blank } from './model';
import { MOCK_MAX } from './emt';
import { readQuizHubSetup, writeQuizHubSetup, QUIZ_HUB_SETUP_KEY } from './quiz-hub-setup';
const w={...blank(),questionCollections:[{id:'kept',title:'Synthetic',items:[],updated:1}]};
const read=(value:unknown)=>readQuizHubSetup(w,{getItem:()=>JSON.stringify(value)});
describe('per-tab quiz hub setup',()=>{
 it('defaults fresh/invalid tabs to general practice and tolerates blocked storage',()=>{
  expect(read(null)).toMatchObject({target:'course',tab:'start',chapter:1,count:10,mode:'practice',mockCount:MOCK_MAX});
  for(const raw of ['bad','[]','x'.repeat(9000)])expect(readQuizHubSetup(w,{getItem:()=>raw}).target).toBe('course');
  expect(readQuizHubSetup(w,{getItem:()=>{throw Error('blocked')}}).target).toBe('course');
  expect(()=>writeQuizHubSetup(read(null),{setItem:()=>{throw Error('blocked')}})).not.toThrow();
 });
 it('roundtrips current setup and accepts absent-version legacy partial records',()=>{
  const setup=read({target:'emt',tab:'evidence',chapter:3,domain:'collection:kept',count:12,mode:'test',minutes:4.5,weighting:'even',history:'new',starredOnly:true,forward:true,mockCount:100});
  let key='',body='';writeQuizHubSetup(setup,{setItem:(k,v)=>{key=k;body=v}});
  expect(key).toBe(QUIZ_HUB_SETUP_KEY);expect(body.length).toBeLessThan(8192);expect(readQuizHubSetup(w,{getItem:()=>body})).toEqual(setup);
  expect(read({target:'emt',chapter:8})).toMatchObject({target:'emt',chapter:8,tab:'start',count:10});
 });
 it('validates stale scopes, future versions and malformed bounds independently',()=>{
  expect(read({version:2,target:'emt'}).target).toBe('course');
  expect(read({target:'emt',tab:'unknown',chapter:42,domain:'collection:deleted',count:0,mode:'wrong',minutes:601,weighting:'wrong',history:'wrong',starredOnly:'true',forward:'true',mockCount:2})).toMatchObject({target:'emt',tab:'start',chapter:1,domain:'collection:deleted',count:10,mode:'practice',minutes:0,weighting:'blueprint',history:'any',starredOnly:false,forward:false,mockCount:MOCK_MAX});
  expect(read({domain:'collection:   '}).domain).toBe('all');
  expect(read({domain:'operations',chapter:41,count:200,minutes:600})).toMatchObject({domain:'operations',chapter:41,count:200,minutes:600});
  expect(read({count:2.5,chapter:1.2,mockCount:90.5})).toMatchObject({count:10,chapter:1,mockCount:MOCK_MAX});
 });
});
