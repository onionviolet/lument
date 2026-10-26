// macOS asset derivation only. Source artwork is retained untouched.
import { mkdir, rm } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
const iconset = 'work/lumen.iconset';
await mkdir(iconset, { recursive: true });
await mkdir('desktop/assets', { recursive: true });
await mkdir('public/icons', { recursive: true });
const resize = (size, out) => execFileSync('sips', ['-s', 'format', 'png', '-z', String(size), String(size), 'assets/branding/lumen-source.png', '--out', out], { stdio: 'ignore' });
resize(1024, 'desktop/assets/lumen.png');
for (const size of [16, 32, 128, 256, 512]) {
  resize(size, `${iconset}/icon_${size}x${size}.png`);
  resize(size * 2, `${iconset}/icon_${size}x${size}@2x.png`);
}
execFileSync('iconutil', ['-c', 'icns', iconset, '-o', 'desktop/assets/lumen.icns']);
for (const size of [32, 180, 192]) resize(size, `public/icons/lumen-${size}.png`);
await rm(iconset, { recursive: true });
console.log('Derived native and web icons from assets/branding/lumen-source.png');
