import { execFile } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { lstatSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { mkdir, mkdtemp, open, rename, rm, rmdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import home from '../src/data/home.json';
import type { WallpaperDevice, WallpaperDisplayEntry, WallpaperDisplayManifest } from '../src/lib/home';

const runFile = promisify(execFile);
const root = fileURLToPath(new URL('../', import.meta.url));
const manifestPath = path.join(root, 'src/data/wallpaper-display.json');
const displayRoot = '/assets/wallpaper-display';
const maxBytes = 2 * 1024 * 1024;
const devices = ['desktop', 'mobile'] as const;
const settings = {
  desktop: { category: 'DesktopWallpaper', maxEdge: 2880 },
  mobile: { category: 'MobileWallpaper', maxEdge: 2560 },
};
type Candidate = { name: string; status: 'adopted' | 'rejected'; quality?: number };
const candidates: Record<WallpaperDevice, Candidate[]> = {
  desktop: [
    { name: 'd39', status: 'adopted' },
    { name: 'd16', status: 'adopted' },
    { name: 'd11', status: 'adopted' },
  ],
  mobile: [
    { name: 'm10', status: 'adopted' },
    { name: 'm14', status: 'adopted' },
    { name: 'm15', status: 'adopted' },
    { name: 'm16', status: 'adopted' },
    { name: 'm26', status: 'adopted' },
    { name: 'm27', status: 'adopted', quality: 85 },
    { name: 'm29', status: 'adopted', quality: 85 },
    { name: 'm30', status: 'adopted' },
    { name: 'm31', status: 'adopted' },
    { name: 'm32', status: 'adopted' },
  ],
};

function adopted(device: WallpaperDevice) {
  return candidates[device].filter(candidate => candidate.status === 'adopted');
}

function assetPath(directory: string, url: string) {
  return path.join(root, directory, url.slice(1));
}

function sha256(bytes: Buffer) {
  return createHash('sha256').update(bytes).digest('hex');
}

function originalUrl(device: WallpaperDevice, file: string) {
  return `/assets/blog/${settings[device].category}/${file}`;
}

function displayUrl(device: WallpaperDevice, source: string, hash: string) {
  return `${displayRoot}/${device}/${path.posix.parse(source).name}.${hash.slice(0, 12)}.avif`;
}

function originalsInHome() {
  return devices.flatMap(device => home.wallpapers[device].map(url => {
    const file = path.posix.basename(url);
    if (!/^[\w.-]+\.avif$/i.test(file) || url !== originalUrl(device, file)) {
      throw new Error(`Invalid ${device} wallpaper original: ${url}`);
    }
    return url;
  }));
}

function readManifest(): WallpaperDisplayManifest {
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  if (manifest.version !== 1 || !manifest.originals || !manifest.desktop || !manifest.mobile) {
    throw new Error('Invalid wallpaper-display.json manifest');
  }
  return manifest;
}

function displayFiles() {
  const directory = assetPath('public', displayRoot);
  if (!lstatSync(directory, { throwIfNoEntry: false })) return [];
  refuseSymlink(directory);
  return readdirSync(directory, { recursive: true, withFileTypes: true })
    .filter(entry => !entry.isDirectory())
    .map(entry => `${displayRoot}/${path.relative(directory, path.join(entry.parentPath, entry.name)).split(path.sep).join('/')}`);
}

export function validateWallpaperDisplay({
  directories, strictCandidates = false, warnDuplicates = false,
}: { directories: string[]; strictCandidates?: boolean; warnDuplicates?: boolean }) {
  const manifest = readManifest();
  const originals = new Set(originalsInHome());
  const assetsByHash = new Map<string, string[]>();
  const entries = new Map<string, WallpaperDisplayEntry>();
  const errors: string[] = [];
  const warnings: string[] = [];
  for (const url of Object.keys(manifest.originals)) {
    if (!originals.has(url)) errors.push(`Unknown original in wallpaper-display.json: ${url}`);
  }
  for (const url of originals) {
    const hash = manifest.originals[url];
    if (!/^[0-9a-f]{64}$/.test(hash)) {
      errors.push(`Missing or invalid original SHA-256: ${url}`);
      continue;
    }
    const matches = assetsByHash.get(hash) ?? [];
    matches.push(url);
    assetsByHash.set(hash, matches);
  }
  for (const device of devices) {
    const expected = new Set(adopted(device).map(({ name }) => originalUrl(device, `${name}.avif`)));
    for (const [source, entry] of Object.entries(manifest[device])) {
      if (strictCandidates && !expected.delete(source)) errors.push(`Unexpected ${device} display mapping: ${source}`);
      if (!home.wallpapers[device].includes(source) || !entry || entry.sourceSha256 !== manifest.originals[source]) {
        errors.push(`Invalid ${device} display source or source SHA-256: ${source}`);
        continue;
      }
      if (!/^[0-9a-f]{64}$/.test(entry.displaySha256) || entry.display !== displayUrl(device, source, entry.displaySha256)) {
        errors.push(`Invalid display path or SHA-256: ${source}`);
        continue;
      }
      if (!Number.isSafeInteger(entry.sourceBytes) || !Number.isSafeInteger(entry.displayBytes)
        || entry.displayBytes <= 0 || entry.displayBytes >= maxBytes || entry.displayBytes >= entry.sourceBytes) {
        errors.push(`Display asset must be smaller than the source and 2 MiB: ${entry.display}`);
      }
      entries.set(source, entry);
    }
    if (strictCandidates) for (const source of expected) errors.push(`Missing adopted display mapping: ${source}`);
  }

  function verifyFile(directory: string, url: string, hash: string | undefined, expectedBytes?: number) {
    const file = assetPath(directory, url);
    const info = statSync(file, { throwIfNoEntry: false });
    if (!info?.isFile()) {
      errors.push(`Missing file: ${directory}${url}`);
      return;
    }
    if (hash && sha256(readFileSync(file)) !== hash) errors.push(`SHA-256 mismatch: ${directory}${url}`);
    if (expectedBytes !== undefined && info.size !== expectedBytes) errors.push(`Byte count mismatch: ${directory}${url}`);
  }

  for (const directory of directories) {
    for (const url of originals) verifyFile(directory, url, manifest.originals[url], entries.get(url)?.sourceBytes);
    for (const entry of entries.values()) verifyFile(directory, entry.display, entry.displaySha256, entry.displayBytes);
  }
  if (warnDuplicates) {
    for (const matches of assetsByHash.values()) {
      if (matches.length > 1) warnings.push(`Duplicate wallpaper SHA-256: ${matches.join(', ')}`);
    }
  }
  const referenced = new Set([...entries.values()].map(entry => entry.display));
  for (const url of displayFiles()) {
    if (!referenced.has(url)) (strictCandidates ? errors : warnings).push(`Unreferenced display file: ${url}`);
  }
  return { errors, warnings, originals: originals.size, displays: entries.size };
}

const encode = `
import json, sys
from PIL import Image, ImageOps

source, output, max_edge, quality = sys.argv[1:]
with Image.open(source) as original:
    image = ImageOps.exif_transpose(original)
    source_width, source_height = image.size
    image.thumbnail((int(max_edge), int(max_edge)), Image.Resampling.LANCZOS)
    image.save(output, format="AVIF", quality=int(quality), speed=4,
               subsampling="4:4:4", icc_profile=image.info.get("icc_profile"))
    print(json.dumps(dict(sourceWidth=source_width, sourceHeight=source_height,
                          displayWidth=image.width, displayHeight=image.height)))
`;

async function findPython() {
  const commands = [
    ...(process.env.WALLPAPER_PYTHON ? [[process.env.WALLPAPER_PYTHON]] : []),
    ...(process.platform === 'win32' ? [
      ['C:\\Users\\Darcy\\AppData\\Local\\Programs\\Python\\Python312\\python.exe'],
      ['py', '-3.12'],
    ] : []),
    ['python'],
  ];
  for (const [command, ...args] of commands) {
    try {
      await runFile(command, [...args, '-c', 'from PIL import features; raise SystemExit(not features.check("avif"))']);
      return { command, args };
    } catch (error) {
      console.warn(`[WARN] Python with Pillow AVIF support unavailable: ${command} ${args.join(' ')} (${(error as Error).message})`);
    }
  }
  throw new Error('Set WALLPAPER_PYTHON to a Python executable with Pillow AVIF support.');
}

function refuseSymlink(filename: string) {
  if (lstatSync(filename, { throwIfNoEntry: false })?.isSymbolicLink()) throw new Error(`Refusing to write through symlink: ${filename}`);
}

async function prepareWallpapers() {
  for (const relative of ['public', 'public/assets', 'src', 'src/data']) refuseSymlink(path.join(root, relative));
  const displayDirectory = assetPath('public', displayRoot);
  refuseSymlink(displayDirectory);
  for (const device of devices) refuseSymlink(path.join(displayDirectory, device));
  refuseSymlink(manifestPath);

  const lockPath = `${manifestPath}.lock`;
  const lock = await open(lockPath, 'wx');
  const nextManifest = `${manifestPath}.${randomUUID()}.tmp`;
  let scratch: string | undefined;
  try {
    const previous = statSync(manifestPath, { throwIfNoEntry: false }) ? readManifest() : undefined;
    const metadata = new Map(originalsInHome().map(url => {
      const source = readFileSync(assetPath('public', url));
      const hash = sha256(source);
      if (previous?.originals[url] && previous.originals[url] !== hash) throw new Error(`Original wallpaper SHA-256 changed: ${url}`);
      return [url, { hash, bytes: source.length }];
    }));
    const manifest: WallpaperDisplayManifest = {
      version: 1,
      originals: Object.fromEntries([...metadata].map(([url, { hash }]) => [url, hash])),
      desktop: {}, mobile: {},
    };
    const generated = new Map<string, Buffer>();
    if (devices.some(device => adopted(device).length)) {
      const { command, args } = await findPython();
      scratch = await mkdtemp(path.join(tmpdir(), 'home-wallpapers-'));
      const output = path.join(scratch, 'display.avif');
      for (const device of devices) {
        for (const { name, quality = 84 } of adopted(device)) {
          const url = originalUrl(device, `${name}.avif`);
          const source = metadata.get(url);
          if (!source) throw new Error(`Adopted ${device} wallpaper missing from home.json: ${url}`);
          const input = assetPath('public', url);
          const { stdout } = await runFile(command, [...args, '-c', encode, input, output, String(settings[device].maxEdge), String(quality)]);
          if (sha256(readFileSync(input)) !== source.hash) throw new Error(`Original wallpaper changed during encoding: ${url}`);
          const display = readFileSync(output);
          if (display.length >= source.bytes || display.length >= maxBytes) throw new Error(`Display for ${name} exceeds the byte limit: ${display.length}`);
          const hash = sha256(display);
          const destination = displayUrl(device, url, hash);
          manifest[device][url] = {
            display: destination, sourceSha256: source.hash, displaySha256: hash,
            sourceBytes: source.bytes, displayBytes: display.length, ...JSON.parse(stdout),
          };
          generated.set(destination, display);
          console.log(`${name}: ${source.bytes} → ${display.length} bytes`);
        }
      }
    }
    for (const [url, bytes] of generated) {
      const destination = assetPath('public', url);
      await mkdir(path.dirname(destination), { recursive: true });
      refuseSymlink(destination);
      await writeFile(destination, bytes, { flag: 'wx' }).catch((error: NodeJS.ErrnoException) => {
        if (error.code !== 'EEXIST' || !readFileSync(destination).equals(bytes)) throw error;
      });
    }
    await writeFile(nextManifest, `${JSON.stringify(manifest, null, 2)}\n`, { flag: 'wx' });
    await rename(nextManifest, manifestPath);
    for (const url of displayFiles()) {
      if (!generated.has(url)) await rm(assetPath('public', url));
    }
    console.log(`Prepared ${generated.size} displays for ${metadata.size} originals.`);
  } finally {
    await rm(nextManifest, { force: true });
    if (scratch) {
      await rm(path.join(scratch, 'display.avif'), { force: true });
      await rmdir(scratch);
    }
    await lock.close();
    await rm(lockPath);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  async function main() {
    if (process.argv.length === 2) {
      await prepareWallpapers();
    } else if (process.argv.length === 3 && process.argv[2] === '--check') {
      const { errors, originals, displays } = validateWallpaperDisplay({ directories: ['public'], strictCandidates: true });
      if (errors.length) throw new Error(errors.join('\n'));
      console.log(`Verified ${originals} wallpaper originals and ${displays} displays.`);
    } else {
      throw new Error('Usage: tsx scripts/prepare-wallpapers.ts [--check]');
    }
  }
  main().catch((error: Error) => { console.error(error.message); process.exitCode = 1; });
}
