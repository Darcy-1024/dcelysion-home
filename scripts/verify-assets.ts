import { readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import home from '../src/data/home.json';

const root = fileURLToPath(new URL('../', import.meta.url));
const assets = [
  ['logo', home.logo],
  ['profile.avatar', home.profile.avatar],
  ...(['desktop', 'mobile'] as const).flatMap(device => [
    [`defaultWallpaper.${device}.poster`, home.defaultWallpaper[device].poster],
    [`defaultWallpaper.${device}.video`, home.defaultWallpaper[device].video],
    ...home.wallpapers[device].map((url, index) => [`wallpapers.${device}[${index}]`, url]),
  ]),
];
const errors: string[] = [];
const origin = 'https://home-assets.invalid';
for (const [field, href] of assets) {
  const url = new URL(href, origin);
  if (url.origin !== origin) continue;
  for (const directory of ['public', 'dist']) {
    const filename = `${directory}${decodeURIComponent(url.pathname)}`;
    const file = statSync(path.resolve(root, filename), { throwIfNoEntry: false });
    if (!file?.isFile()) errors.push(`${field}: missing file ${filename}`);
  }
}
const built = readdirSync(path.join(root, 'dist'), { recursive: true, withFileTypes: true });
for (const entry of built) {
  if (!entry.isDirectory() && /\.(ttf|otf)$/i.test(entry.name)) {
    errors.push(`Unexpected raw font: ${path.relative(root, path.join(entry.parentPath, entry.name))}`);
  }
}
if (errors.length) throw new Error(errors.join('\n'));
console.log('Homepage assets and built font formats verified.');
