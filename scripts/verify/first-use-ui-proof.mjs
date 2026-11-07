// Synthetic first-use journeys. Run against an isolated source/preview origin.
import { chromium } from 'playwright';
import { expect } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';
const origin = process.env.LUMEN_PROOF_ORIGIN || 'http://127.0.0.1:5196';
if (origin === 'http://127.0.0.1:5173') throw new Error('Use an isolated proof origin.');
const output = 'work/ui-first-use-proof-2026-11-01';
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
const page = await context.newPage();
page.setDefaultTimeout(7000);
const errors = [], passed = [];
page.on('pageerror', e => errors.push(String(e)));
const nav = name => page.locator('.sidebar').getByRole('button', { name, exact: true }).click();
const button = name => page.getByRole('button', { name, exact: true });
async function shot(name) { await page.screenshot({ path: `${output}/${name}.png`, fullPage: true }); }
async function saved() { await expect(page.locator('.save-bar')).toContainText('Saved on this device'); }
try {
  await page.goto(origin);
  await expect(button('Try sample practice')).toBeVisible();
  await button('Try sample practice').click();
  await expect(page.locator('.study-workspace')).toBeVisible();
  await saved();
  await page.reload();
  await expect(page.locator('.study-workspace')).toBeVisible();
  passed.push('One-click sample practice persists and restores after reload');

  await nav('Practice quizzes');
  await expect(button('Practice study sets')).toBeVisible();
  await expect(page.getByRole('heading', {name:'Practice by chapter',exact:true})).toHaveCount(0);
  await expect(page.getByRole('region', {name:'Resume'}).getByRole('button')).toHaveCount(0);
  await shot('general-practice');
  await page.getByLabel('Practice target', {exact:true}).selectOption('emt');
  await expect(button('Start quiz')).toBeDisabled();
  await expect(button('Create or review questions')).toBeVisible();
  await expect(page.getByRole('heading', {name:'Practice by chapter',exact:true})).toBeVisible();
  await shot('emt-empty');
  await page.getByLabel('Practice target', {exact:true}).selectOption('course');
  await page.getByRole('button').filter({has:page.getByRole('heading',{name:'Derivatives, from first principles',exact:true})}).click();
  await expect(page.getByRole('heading', {name:'Practice by objective',exact:true})).toBeVisible();
  await expect(button('Add course material')).not.toBeVisible();
  passed.push('General practice defaults, explicit EMT target, unavailable launches disabled, course route opens practice');

  await page.getByRole('group', {name:'Course sections'}).getByRole('button', {name:'Lessons & artifacts',exact:true}).click();
  await expect(button('Check response')).toBeVisible();
  await expect(page.getByRole('textbox', {name:'Unit 1 title',exact:true})).not.toBeVisible();
  await page.getByText('Edit course structure', {exact:true}).click();
  await expect(page.getByRole('textbox', {name:'Unit 1 title',exact:true})).toBeVisible();
  await shot('lesson-structure');
  passed.push('Lesson first, structure editor still available on demand');

  await nav('Sources & notes');
  await expect(page.getByRole('heading', {name:'Your notes',exact:true})).toHaveCount(0);
  await page.locator('main').getByRole('button', {name:/Derivatives, from first principles/}).first().click();
  await expect(page.getByRole('heading', {name:'Rate of change',exact:true})).toBeVisible();
  await expect(page.getByLabel('Author', {exact:true})).not.toBeVisible();
  await expect(button('Chinese reading aid')).toHaveCount(0);
  await page.getByText('Source details and revisions', {exact:true}).click();
  await expect(page.getByLabel('Author', {exact:true})).toBeVisible();
  await shot('source-reader');
  passed.push('Sources visible without notes, reading visible before optional metadata, language help contextual');

  await nav('Learning studio');
  await expect(page.getByRole('heading',{name:'AI assistance is off',exact:true})).toBeVisible();
  await expect(button('Preview request')).toBeDisabled();
  await button('Set up AI assistance').click();
  await expect(page.getByRole('heading',{name:'Settings & backup',exact:true})).toBeVisible();
  await expect(page.getByLabel('Enable AI assistance')).not.toBeChecked();
  passed.push('AI prerequisite visible with working setup navigation and no silent enablement');

  await nav('Question collections');
  await expect(page.getByRole('heading',{name:'Questions from your material',exact:true})).toBeVisible();
  await expect(page.getByLabel('Authoring draft file',{exact:true})).not.toBeVisible();
  await page.getByText('Import questions and reviewed collections',{exact:true}).click();
  await expect(page.getByLabel('Authoring draft file',{exact:true})).toBeVisible();
  passed.push('Question purpose explained and advanced import paths remain reachable');

  await nav('Sources & notes');
  await button('New note').first().click();
  const note = page.getByRole('dialog');
  await note.getByLabel('Note title').fill('Synthetic first-use note');
  await note.locator('textarea.note-editor').fill('A learner note for the isolated UI proof.');
  await saved();
  await note.getByRole('button',{name:'Done',exact:true}).click();
  await page.reload();
  await nav('Sources & notes');
  await expect(page.getByRole('heading',{name:'Your notes',exact:true})).toBeVisible();
  await expect(page.getByRole('heading',{name:'Synthetic first-use note',exact:true})).toBeVisible();
  passed.push('Note autosave persists, Done closes the editor, and a populated library remains note-first');

  await nav('Study sets');
  await page.getByRole('heading',{name:'Derivatives, from first principles',exact:true}).click();
  await expect(button('Start learning')).toBeVisible();
  await page.getByText('Choose a study mode',{exact:true}).click();
  for (const mode of ['Flashcards','Learn','Test','Write','Spell','Match']) await expect(page.getByRole('button',{name:new RegExp('^'+mode)}).first()).toBeVisible();
  await page.getByRole('button',{name:/^Learn.*Mixed/}).click();
  await expect(page.getByLabel('Strict answers (exact characters)')).not.toBeVisible();
  await page.getByText('Answer checking options',{exact:true}).click();
  await expect(page.getByLabel('Strict answers (exact characters)')).toBeVisible();
  passed.push('Recommended study and all six modes remain reachable; answer rules disclosed on demand');

  await nav('Overview');
  await page.setViewportSize({width:390,height:844});
  await expect(button('Resume studying')).toBeVisible();
  const fits = await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
  expect(fits).toBe(true);
  await shot('mobile-overview');
  passed.push('Narrow overview fits viewport and retains resume action');
  expect(errors).toEqual([]);
} finally {
  await writeFile(`${output}/result.json`,JSON.stringify({origin,passed,errors},null,2));
  await browser.close();
}
console.log(JSON.stringify({passed,errors},null,2));
