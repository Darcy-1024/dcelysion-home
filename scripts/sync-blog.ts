import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
import { copyFile, lstat, mkdir, mkdtemp, readdir, readFile, realpath, rm, rmdir, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

import { BLOG_ORIGINS, PROBE_BYTES, PROBE_PATH, PROBE_SHA256, VERSION_PATH } from '../src/lib/blog-route';

const runFile = promisify(execFile);

/** Explicit snapshot sync; normal builds use the checked-in snapshot only. */
const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const check = process.argv.includes('--check');
const args = process.argv.slice(2).filter((arg) => arg !== '--' && arg !== '--check');
if (args.length > 1 || args[0]?.startsWith('-')) throw new Error('Usage: pnpm sync:blog -- [--check] [blog-source-directory]');
const requestedSource = path.resolve(args[0] ?? 'F:/DcElysion-blog');
type Copy = { source: string; destination: string; wallpaper: boolean };
const copies: Copy[] = [];

function inside(root: string, target: string): boolean {
  const relative = path.relative(root, target);
  return relative === '' || (!relative.startsWith(`..${path.sep}`) && relative !== '..' && !path.isAbsolute(relative));
}

async function sourceFile(root: string, relative: string, label = relative): Promise<string> {
  const target = path.resolve(root, relative);
  if (!inside(root, target)) throw new Error(`Source path escapes its directory at ${label}: ${relative}`);
  const canonical = await realpath(target).catch(() => { throw new Error(`Missing source file at ${label}: ${relative}`); });
  if (!inside(root, canonical)) throw new Error(`Source symlink escapes its directory at ${label}: ${relative}`);
  if (!(await stat(canonical)).isFile()) throw new Error(`Expected a file at ${label}: ${relative}`);
  return canonical;
}

async function exportManifest(source: string) {
  const exporter = await sourceFile(source, 'scripts/export-home-sync.ts');
  const temp = await mkdtemp(path.join(tmpdir(), 'home-sync-'));
  const output = path.join(temp, 'manifest.json');
  try {
    await runFile(process.execPath, ['--import', import.meta.resolve('tsx'), exporter, '--output', output], { cwd: source });
    return object(JSON.parse(await readFile(output, 'utf8')), 'manifest');
  } finally {
    await rm(output, { force: true });
    await rmdir(temp);
  }
}

function string(value: unknown, label: string): string {
  if (typeof value !== 'string' || !value.trim()) throw new Error(`Expected nonempty string at ${label}`);
  return value;
}
function object(value: unknown, label: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(`Expected object at ${label}`);
  return value as Record<string, unknown>;
}
function array(value: unknown, label: string): unknown[] {
  if (!Array.isArray(value) || !value.length) throw new Error(`Expected nonempty array at ${label}`);
  return value;
}
function httpUrl(value: unknown, label: string, base?: string): string {
  const text = string(value, label).trim();
  let url: URL;
  try { url = new URL(text, base); } catch { throw new Error(`Invalid URL at ${label}`); }
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) throw new Error(`Expected HTTP(S) URL without credentials at ${label}`);
  return base ? url.href : text;
}

function planCopy(source: string, relativeDestination: string, wallpaper = false): string {
  const destination = path.resolve(projectRoot, relativeDestination);
  if (!inside(projectRoot, destination)) throw new Error('Output path escapes project directory');
  copies.push({ source, destination, wallpaper });
  return `/${relativeDestination.replace(/^public\//, '')}`;
}

async function asset(root: string, value: unknown, category: string, label: string): Promise<string> {
  const configured = string(value, label);
  if (/^https?:\/\//i.test(configured)) return httpUrl(configured, label);
  if (configured.includes('\\') || configured.includes('\0') || configured.includes('?') || configured.includes('#')) throw new Error(`Invalid local asset path at ${label}`);
  const parts = configured.replace(/^\//, '').split('/');
  if (parts.some((part) => !part || part === '.' || part === '..' || part.includes(':'))) throw new Error(`Unsafe local asset path at ${label}`);
  const source = await sourceFile(root, `${configured.startsWith('/') ? 'public' : 'src'}/${parts.join('/')}`, label);
  const basename = parts.at(-1)!;
  return planCopy(source, `public/assets/blog/${category}/${basename}`, category === 'DesktopWallpaper' || category === 'MobileWallpaper');
}

async function existingWallpaperMatches({ source, destination }: Copy): Promise<boolean> {
  const existing = await readFile(destination).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== 'ENOENT') throw error;
  });
  if (!existing) return false;
  const sourceHash = createHash('sha256').update(await readFile(source)).digest('hex');
  const existingHash = createHash('sha256').update(existing).digest('hex');
  if (sourceHash !== existingHash) {
    throw new Error(`Wallpaper SHA-256 conflict at ${path.relative(projectRoot, destination)}: source ${sourceHash}, existing ${existingHash}. Existing original retained.`);
  }
  return true;
}

async function safeOutput(destination: string): Promise<void> {
  // Refuse existing symlinks in output ancestry, including an existing target file.
  let current = projectRoot;
  for (const part of path.relative(projectRoot, destination).split(path.sep)) {
    current = path.join(current, part);
    try {
      if ((await lstat(current)).isSymbolicLink()) throw new Error(`Refusing output symlink: ${current}`);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
  }
}

async function main() {
  const homeOverrides = JSON.parse(await readFile(path.join(projectRoot, 'src/data/home.json'), 'utf8'));
  const source = await realpath(requestedSource).catch(() => { throw new Error(`Blog source directory does not exist: ${requestedSource}`); });
  if (!(await stat(source)).isDirectory()) throw new Error('Blog source must be a directory');
  const packagePath = await sourceFile(source, 'package.json');
  const sourcePackage = JSON.parse(await readFile(packagePath, 'utf8'));
  if (!sourcePackage.dependencies?.astro && !sourcePackage.devDependencies?.astro) throw new Error('Source is not an Astro blog: missing astro dependency');
  const manifest = await exportManifest(source);
  if (manifest.version !== 1) throw new Error('Expected version === 1');
  const route = object(manifest.blogRoute, 'blogRoute');
  const origins = object(route.origins, 'blogRoute.origins');
  if (origins.cloudflare !== BLOG_ORIGINS.cloudflare || origins.edgeone !== BLOG_ORIGINS.edgeone
    || route.versionPath !== VERSION_PATH || route.probeBytes !== PROBE_BYTES || route.probePath !== PROBE_PATH || route.probeSha256 !== PROBE_SHA256) {
    throw new Error('Blog route mismatch. Check both origins, the version path and the probe path, length and digest in src/lib/blog-route.ts');
  }
  console.log('Blog origins and probe contract match.');
  const music = object(manifest.music, 'music');
  if (music.version !== 1) throw new Error('Expected music.version === 1');
  const profile = object(manifest.profile, 'profile');
  const wallpapers = object(manifest.wallpapers, 'wallpapers');
  const site = object(manifest.site, 'site');
  const blogUrl = httpUrl(site.site_url, 'site.site_url');
  const links = array(profile.links, 'profile.links').map((value, index) => {
    const label = `profile.links[${index}]`;
    const link = object(value, label);
    return { name: string(link.name, `${label}.name`), icon: link.icon, url: link.url, label };
  });
  const socials = ['QQ', 'Email', 'Bilibili'].map((name) => {
    const matches = links.filter((link) => link.name === name);
    if (matches.length !== 1) throw new Error(`Expected exactly one ${name} link at profile.links`);
    const link = matches[0];
    const icon = string(link.icon, `${link.label}.icon`).trim();
    if (name === 'Email') {
      const emailUrl = string(link.url, `${link.label}.url`).trim();
      if (!/^mailto:[^\s@]+@[^\s@]+\.[^\s@]+$/i.test(emailUrl) || /[?#]/.test(emailUrl)) throw new Error(`Expected a plain mailto address at ${link.label}.url`);
      return { name, icon, encodedEmail: Buffer.from(emailUrl.slice(7), 'utf8').toString('base64'), label: '发送邮件', title: '邮箱' };
    }
    const label = name === 'Bilibili' ? '哔哩哔哩（新标签页）' : `${name}（新标签页）`;
    const title = name === 'Bilibili' ? 'B站' : name;
    return { name, icon, url: httpUrl(link.url, `${link.label}.url`), label, title };
  });
  const ids = new Set<string>();
  const tracks = array(music.tracks, 'music.tracks').map((value, index) => {
    const label = `music.tracks[${index}]`;
    const item = object(value, label);
    const id = string(item.id, `${label}.id`).trim();
    if (ids.has(id)) throw new Error(`Duplicate id at ${label}.id: ${id}`);
    ids.add(id);
    const cover = item.cover === undefined || (typeof item.cover === 'string' && !item.cover.trim()) ? '' : httpUrl(item.cover, `${label}.cover`, blogUrl);
    return { id, name: string(item.name, `${label}.name`).trim(), artist: string(item.artist, `${label}.artist`).trim(), url: httpUrl(item.url, `${label}.url`, blogUrl), cover, ...(item.lrc === undefined ? {} : { lrc: string(item.lrc, `${label}.lrc`) }) };
  });
  const accentHue = site.accentHue;
  if (typeof accentHue !== 'number' || !Number.isFinite(accentHue) || accentHue < 0 || accentHue > 360) throw new Error('site.accentHue must be between 0 and 360');
  const wall = async (device: string, category: string) => {
    const label = `wallpapers.${device}`;
    const value = wallpapers[device];
    return typeof value === 'string' ? [await asset(source, value, category, label)]
      : Promise.all(array(value, label).map((item, index) => asset(source, item, category, `${label}[${index}]`)));
  };
  let avatarUrl = await asset(source, profile.avatar, 'profile', 'profile.avatar');
  let avatarCopy: Copy | undefined;
  if (avatarUrl.startsWith('/assets/blog/profile/')) {
    avatarCopy = copies.pop();
    if (avatarCopy) {
      const stem = path.basename(avatarCopy.destination, path.extname(avatarCopy.destination));
      avatarUrl = `/assets/blog/profile/${stem}.webp`;
    }
  }
  const home = {
    profile: { name: string(homeOverrides.profile.name, 'home.profile.name').trim(), bio: string(profile.bio, 'profile.bio').trim(), avatar: avatarUrl },
    logo: homeOverrides.logo,
    defaultWallpaper: homeOverrides.defaultWallpaper,
    socials, blogUrl,
    wallpapers: { desktop: await wall('desktop', 'DesktopWallpaper'), mobile: await wall('mobile', 'MobileWallpaper') }, tracks, accentHue,
  };
  const favicons = array(site.favicon, 'site.favicon').map((item, index) => object(item, `site.favicon[${index}]`));
  const faviconIndex = Math.max(0, favicons.findIndex((item) => item.sizes === '64x64'));
  const faviconLabel = `site.favicon[${faviconIndex}].src`;
  const faviconSrc = string(favicons[faviconIndex].src, faviconLabel);
  if (!faviconSrc.startsWith('/') || path.extname(faviconSrc).toLowerCase() !== '.png') throw new Error(`Expected a local public PNG at ${faviconLabel}`);
  planCopy(await sourceFile(source, `public/${faviconSrc.slice(1)}`, faviconLabel), 'public/favicon.png');
  const appleIconIndex = favicons.findIndex((item) => item.sizes === '180x180');
  if (appleIconIndex !== -1) {
    const appleIconLabel = `site.favicon[${appleIconIndex}].src`;
    const appleIconSrc = string(favicons[appleIconIndex].src, appleIconLabel);
    if (!appleIconSrc.startsWith('/') || path.extname(appleIconSrc).toLowerCase() !== '.png') throw new Error(`Expected a local public PNG at ${appleIconLabel}`);
    planCopy(await sourceFile(source, `public/${appleIconSrc.slice(1)}`, appleIconLabel), 'public/apple-touch-icon.png');
  }
  const targets = new Map<string, string>();
  const wallpaperCopies = new Map<string, Copy>();
  for (const copy of copies) {
    const previous = targets.get(copy.destination);
    if (previous && previous !== copy.source) throw new Error(`Asset filename collision: ${copy.destination}`);
    targets.set(copy.destination, copy.source);
    if (copy.wallpaper) wallpaperCopies.set(copy.destination, copy);
  }
  const output = path.join(projectRoot, 'src/data/home.json');
  const avatarWebp = avatarCopy ? path.join(projectRoot, 'public', avatarUrl.slice(1)) : undefined;
  for (const target of [...targets.keys(), ...(avatarWebp ? [avatarWebp, avatarCopy!.destination] : []), output]) await safeOutput(target);
  const retainedWallpapers = new Set<string>();
  for (const [destination, copy] of wallpaperCopies) {
    if (await existingWallpaperMatches(copy)) retainedWallpapers.add(destination);
  }
  let avatarBytes: Buffer | undefined;
  if (avatarCopy && avatarWebp) {
    const avatarSource = avatarCopy.source;
    const convertAvatar = (bin: string) => runFile(bin, [avatarSource, '-resize', '450x450^', '-gravity', 'center', '-extent', '450x450', '-quality', '88', 'webp:-'], { encoding: 'buffer' });
    try {
      const { stdout } = await convertAvatar('magick').catch(() => convertAvatar('C:\\Program Files\\ImageMagick-7.1.2-Q16-HDRI\\magick.exe'));
      avatarBytes = stdout;
    } catch (error) {
      console.warn(`ImageMagick could not convert profile.avatar; using the original image: ${error instanceof Error ? error.message : error}`);
      targets.set(avatarCopy.destination, avatarCopy.source);
      home.profile.avatar = `/assets/blog/profile/${path.basename(avatarCopy.destination)}`;
    }
  }
  const generated = new Map<string, Buffer>([[output, Buffer.from(`${JSON.stringify(home, null, 2)}\n`)]]);
  if (avatarWebp && avatarBytes) generated.set(avatarWebp, avatarBytes);
  console.log(`Blog source: ${source}\nManifest version: ${manifest.version}; music.version: ${music.version}`);
  if (check) {
    const added: string[] = [], changed: string[] = [];
    const relative = (file: string) => path.relative(projectRoot, file).split(path.sep).join('/');
    for (const destination of [...targets.keys(), ...generated.keys()].sort()) {
      if (retainedWallpapers.has(destination)) continue;
      try {
        const existing = await readFile(destination);
        const expected = generated.get(destination) ?? await readFile(targets.get(destination)!);
        if (!existing.equals(expected)) changed.push(relative(destination));
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
        added.push(relative(destination));
      }
    }
    const assets = path.join(projectRoot, 'public/assets/blog');
    await safeOutput(assets);
    const entries = await readdir(assets, { recursive: true, withFileTypes: true }).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== 'ENOENT') throw error;
      return [];
    });
    const unreferenced = entries.filter(entry => !entry.isDirectory())
      .map(entry => path.join(entry.parentPath, entry.name))
      .filter(file => !targets.has(file) && !generated.has(file)).map(relative).sort();
    for (const [label, files] of [['Added', added], ['Changed', changed], ['Unreferenced (retained)', unreferenced]] as const) {
      console.log(`${label} (${files.length}):${files.map(file => `\n  ${file}`).join('')}`);
    }
  } else {
    for (const [destination, input] of targets) {
      if (retainedWallpapers.has(destination)) continue;
      await mkdir(path.dirname(destination), { recursive: true });
      const wallpaper = wallpaperCopies.get(destination);
      if (wallpaper) {
        await copyFile(input, destination, constants.COPYFILE_EXCL).catch(async (error: NodeJS.ErrnoException) => {
          if (error.code !== 'EEXIST') throw error;
          await safeOutput(destination);
          if (!await existingWallpaperMatches(wallpaper)) throw error;
        });
      } else {
        await copyFile(input, destination);
      }
    }
    for (const [destination, bytes] of generated) {
      await mkdir(path.dirname(destination), { recursive: true });
      await writeFile(destination, bytes);
    }
  }
  console.log(`${check ? 'Validated' : 'Synced'} ${home.wallpapers.desktop.length} desktop wallpapers, ${home.wallpapers.mobile.length} mobile wallpapers, ${tracks.length} tracks.`);
}
main().catch((error: unknown) => { console.error(`sync:blog failed: ${error instanceof Error ? error.message : String(error)}`); process.exitCode = 1; });

