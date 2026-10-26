import { _electron as electron } from 'playwright';
import { expect } from '@playwright/test';
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import path from 'node:path';
const bundle = path.resolve('work/logo-desktop-packages/Lumen-darwin-arm64/Lumen.app');
const profile = await mkdtemp(path.resolve('work/logo-proof-profile-'));
const hash = b => createHash('sha256').update(b).digest('hex');
let app;
try {
  const plist = JSON.parse(execFileSync('plutil', ['-convert', 'json', '-o', '-', `${bundle}/Contents/Info.plist`], { encoding: 'utf8' }));
  const resource = `${bundle}/Contents/Resources/${plist.CFBundleIconFile}`;
  expect(hash(await readFile(resource))).toBe(hash(await readFile('desktop/assets/lumen.icns')));
  app = await electron.launch({ executablePath: `${bundle}/Contents/MacOS/Lumen`, env: { ...process.env, LUMEN_DESKTOP_PROFILE: profile, LUMEN_DESKTOP_TEST: '1' } });
  const page = await app.firstWindow();
  await expect(page.locator('.brand-art')).toBeVisible();
  expect(page.url()).toBe('lumen://app/');
  const details = await app.evaluate(async ({ app }, bundle) => ({
    profile: app.getPath('userData'),
    packaged: app.isPackaged,
  }), bundle);
  expect(details.profile).toBe(profile);
  expect(details.packaged).toBe(true);
  const images = await page.locator('.brand-art').evaluateAll(imgs => imgs.every(i => i.complete && i.naturalWidth === 192));
  expect(images).toBe(true);
  for (const size of [32, 180, 192]) expect(await page.evaluate(async size => (await fetch(`/icons/lumen-${size}.png`)).status, size)).toBe(200);
  await page.screenshot({ path: 'outputs/lumen-logo-desktop.png' });
  expect(await readFile('dist/sw.js', 'utf8')).toContain('/icons/lumen-192.png');
  await writeFile('outputs/lumen-logo-verification.json', JSON.stringify({ date: new Date().toISOString(), bundle, bundleIcon: plist.CFBundleIconFile, iconSha256: hash(await readFile(resource)), packaged: true, isolatedProfile: true, sidebarImage: true, faviconSurfaces: [32, 180, 192], offlinePrecacheEntryVerified: true, nativeBundleIconVerified: true, userInstanceUntouched: true }, null, 2) + '\n');
  console.log('PASS packaged CFBundleIconFile bytes, isolated launch, sidebar, web icons, offline precache entry');
} finally {
  if (app) await app.close();
  await rm(profile, { recursive: true, force: true });
}
