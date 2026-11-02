// Synthetic source-server journey; never use a real learner origin.
import {chromium} from 'playwright';
import {expect} from '@playwright/test';
const origin=process.env.LUMEN_PROOF_ORIGIN || 'http://127.0.0.1:5198';
if(origin.includes(':5173')) throw Error('Use an isolated synthetic origin');
const {mkdir}=await import('node:fs/promises'); await mkdir('work/study-scroll-2026-11-02',{recursive:true});
const browser=await chromium.launch({channel:'chrome',headless:true});
const page=await browser.newPage({viewport:{width:1280,height:900}});page.setDefaultTimeout(7000);
const errors=[];page.on('pageerror',e=>errors.push(String(e)));
try {
 await page.route(origin + '/',r=>r.fulfill({contentType:'text/html',body:'<html></html>'}));await page.goto(origin + '/');
 await page.evaluate(async()=>{
  const db=await import('/src/db.ts'),{demo}=await import('/src/demo.ts'),{newItem}=await import('/src/assessment.ts');
  const w=structuredClone(await db.loadOrSeed(demo));const s=w.sources[0];
  const q=newItem({id:s.id,revision:s.current,title:s.title,excerpt:'Synthetic fixture'});q.prompt='One plus one?';q.options[0].text='Two';q.options[1].text='Three';q.key=[q.options[0].id];q.explanation='One plus one is two.';
  w.questionCollections=Array.from({length:41},(_,i)=>({id:`ch-${i+1}`,title:`EMT | JBL chapter ${i+1}`,items:[{...q,id:`q-${i}`}],updated:1}));
  w.questionCollections.push({id:'cs',title:'CS | Loops',items:[{...q,id:'cs-q'}],updated:1});await db.save(w);
 });
 await page.unroute(origin + '/');await page.reload();
 const subject=page.locator('.deck-subject').filter({has:page.locator('summary strong').getByText('EMT',{exact:true})});
 await subject.locator(':scope > summary').click();
 await expect(subject.locator('.deck-card').first()).not.toBeVisible();
 await subject.locator('.deck-section > summary').click();
 const late=page.locator('#questions-ch-41');await late.scrollIntoViewIfNeeded();await late.click();
 await expect(page.getByText('One plus one?',{exact:true})).toBeVisible();
 await page.getByRole('button',{name:'Back to decks',exact:true}).click();
 await expect(late).toBeFocused();await expect(late).toBeInViewport();
 await page.getByRole('button',{name:'Collapse Chapter practice',exact:true}).click();
 await expect(subject.locator('.deck-section > summary')).toBeFocused();
 await expect(late).not.toBeVisible();
 await page.getByRole('searchbox').fill('Computer Science');await expect(page.getByRole('heading',{name:'CS | Loops',exact:true})).toBeVisible();
 await page.getByRole('button',{name:'Clear search',exact:true}).click();await expect(late).not.toBeVisible();
 await expect(subject).toHaveAttribute('open','');
 await page.getByRole('searchbox').fill('chapter 41');await expect(late).toBeVisible();
 await page.reload();await expect(page.getByRole('searchbox')).toHaveValue('chapter 41');await expect(late).toBeVisible();
 await page.getByRole('button',{name:'Collapse all',exact:true}).click();await expect(late).not.toBeVisible();
 await page.setViewportSize({width:640,height:450});await page.getByRole('searchbox').fill('chapter 41');
 await expect(page.locator('.study-toolbar')).toHaveCSS('position','static');
 if(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth))throw Error('Horizontal overflow');
 await page.getByRole('searchbox').focus();await page.keyboard.press('Tab');await expect(page.getByRole('button',{name:'Clear search',exact:true})).toBeFocused();
 await page.screenshot({path:'work/study-scroll-2026-11-02/narrow.png',fullPage:true});
 if(errors.length)throw Error(errors.join('\n'));console.log('PASS: 41 chapters, collapsed subsections, late-deck focus/viewport return, collapse focus, subject search, clear restores expansion, reload, Collapse all, short/narrow layout and keyboard');
}finally{await browser.close();}
