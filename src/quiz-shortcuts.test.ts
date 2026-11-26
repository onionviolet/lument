import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { createElement } from 'react';
import { readQuizShortcuts, writeQuizShortcuts, QUIZ_SHORTCUTS_KEY } from './quiz-shortcuts';
import QuizShortcuts from './QuizShortcuts';
describe('device quiz shortcuts preference',()=>{
 it('keeps current behavior by default and restores only explicit off',()=>{
  for(const value of [null,'on','unknown','false'])expect(readQuizShortcuts({getItem:()=>value})).toBe(true);
  expect(readQuizShortcuts({getItem:()=> 'off'})).toBe(false);
 });
 it('persists explicit on/off and tolerates unavailable device storage',()=>{
  const saved=new Map<string,string>();const storage={getItem:(key:string)=>saved.get(key)??null,setItem:(key:string,value:string)=>{saved.set(key,value)}};
  writeQuizShortcuts(false,storage);expect(saved.get(QUIZ_SHORTCUTS_KEY)).toBe('off');expect(readQuizShortcuts(storage)).toBe(false);
  writeQuizShortcuts(true,storage);expect(readQuizShortcuts(storage)).toBe(true);
  expect(readQuizShortcuts({getItem:()=>{throw Error('blocked')}})).toBe(true);
  expect(()=>writeQuizShortcuts(false,{setItem:()=>{throw Error('blocked')}})).not.toThrow();
 });
 it('explains actual shortcuts while preserving forward-only navigation restrictions',()=>{
  const html=(exam:boolean,forward:boolean)=>renderToStaticMarkup(createElement(QuizShortcuts,{enabled:false,change:()=>{},keys:'Keys: 1–9 choose',exam,forward}));
  expect(html(false,false)).toContain('Keyboard shortcuts · Off');expect(html(false,false)).toContain('P or Left arrow back');expect(html(false,false)).not.toContain('F flag');
  expect(html(true,true)).toContain('F flag');expect(html(true,true)).not.toContain('P or Left arrow back');
  expect(html(true,true)).toContain('Buttons and answer fields keep their normal keyboard controls');
 });
});
