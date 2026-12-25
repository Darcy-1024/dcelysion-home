// Use the same Playwright runtime as verify-blog-route-browser.mjs, after building dist.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const runtime = process.env.BLOG_ROUTE_BROWSER_RUNTIME;
if (!runtime) throw new Error('Set BLOG_ROUTE_BROWSER_RUNTIME to the bundled node/node_modules directory');
const { chromium } = await import(pathToFileURL(resolve(runtime, 'playwright/index.mjs')).href);
const home = JSON.parse(await readFile('src/data/home.json', 'utf8'));
const displayMap = await readFile('src/data/wallpaper-display.json', 'utf8').then(JSON.parse, error => {
  if (error.code === 'ENOENT') return {};
  throw error;
});
const origin = 'http://127.0.0.1:4390';
const displayPrefix = '/assets/wallpaper-display/';
const originalPrefix = { desktop: '/assets/blog/DesktopWallpaper/', mobile: '/assets/blog/MobileWallpaper/' };
const randomPath = path => path.startsWith(displayPrefix) || Object.values(originalPrefix).some(prefix => path.startsWith(prefix));
const pathname = request => new URL(request.url()).pathname;
const browser = await chromium.launch({ channel: process.env.BLOG_ROUTE_BROWSER_CHANNEL || 'msedge' });

async function withPage(width, verify) {
  const page = await browser.newPage({ viewport: { width, height: 800 }, reducedMotion: 'no-preference' });
  page.setDefaultTimeout(8000);
  const poster = Promise.withResolvers();
  const video = Promise.withResolvers();
  const requests = [];
  const errors = [];
  const fixture = { poster, video, requests, blocked: undefined, delayed: undefined };
  page.on('request', request => requests.push(pathname(request)));
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.hostname === 'wallpapers.dcelysion.cn') {
      await video.promise;
      return route.abort();
    }
    if (url.origin !== origin) return route.abort();
    if (url.pathname.startsWith('/assets/wallpapers/')) await poster.promise;
    if (url.pathname === fixture.blocked) return route.abort();
    if (url.pathname === fixture.delayed?.path) await fixture.delayed.response.promise;
    const path = decodeURIComponent(url.pathname);
    return route.fulfill({ path: resolve('dist', path === '/' ? 'index.html' : path.slice(1)) });
  });
  try {
    await verify(page, fixture);
    assert.deepEqual(errors, [], 'unexpected pageerror');
  } finally {
    poster.resolve();
    video.resolve();
    fixture.delayed?.response.resolve();
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    await page.close();
  }
}

async function verifyFirstLoad(page, { poster, video, requests }, device) {
  const first = page.waitForRequest('https://wallpapers.dcelysion.cn/**');
  await page.goto(origin, { waitUntil: 'commit' });
  assert.equal((await first).url(), home.defaultWallpaper[device].video);
  assert.notEqual(await page.evaluate(() => document.readyState), 'complete');
  assert.deepEqual(requests.filter(path => path.endsWith('.webp') && path.includes('/wallpapers/')),
    [home.defaultWallpaper[device].poster]);
  poster.resolve();
  const music = page.waitForRequest(/\/music\.[^/]+\.js$/);
  assert.ok(!requests.some(path => path.startsWith('/_astro/music.')));
  video.resolve();
  await music;
  await page.locator('video').waitFor({ state: 'detached' });
  await page.waitForLoadState('load');
  assert.equal(requests.filter(path => path.endsWith('.mp4')).length, 1);
  assert.deepEqual(requests.filter(randomPath), [], 'random wallpaper requested before a click');
  await page.locator('.music-trigger').click();
  await page.getByRole('dialog').waitFor();
  assert.match(await page.locator('#panel-title').textContent(), /音乐/);
  console.log(device + ': video requested before load, correct poster, music usable after video failure, 0 initial random wallpaper requests');
}

function choices(device) {
  const mappings = displayMap[device] ?? displayMap;
  const displayUrl = entry => typeof entry === 'string' ? entry : entry?.display;
  return home.wallpapers[device].map(entry => {
    const original = entry.startsWith(displayPrefix)
      ? Object.keys(mappings).find(path => path.startsWith(originalPrefix[device]) && displayUrl(mappings[path]) === entry)
      : entry;
    const path = displayUrl(mappings[original]) ?? entry;
    assert.ok(path.startsWith(originalPrefix[device]) || path.startsWith(displayPrefix), `Unexpected ${device} wallpaper: ${path}`);
    return { path, ...(path.startsWith(displayPrefix) && original ? { original } : {}) };
  });
}

async function verifySwitches(page, fixture, device) {
  const trigger = page.locator('.wallpaper-trigger');
  const restore = page.locator('.wallpaper-restore');
  const notice = page.locator('.wallpaper-notice');
  const video = page.locator('video');
  const candidates = choices(device);
  const first = candidates.find(candidate => !candidate.original) ?? candidates[0];
  assert.ok(first, `no ${device} wallpaper candidates`);
  const second = candidates.find(candidate => candidate.original && candidate.path !== first.path)
    ?? candidates.find(candidate => candidate.path !== first.path);
  // Fresh URLs ensure the delayed requests reach the route even after prior image loads.
  const unused = candidates.filter(candidate => candidate.path !== first.path && candidate.path !== second?.path);
  const [restoreCandidate, resizeCandidate] = unused;
  assert.ok(second && restoreCandidate && (device !== 'desktop' || resizeCandidate),
    `${device} needs distinct wallpapers to test consecutive switches and delayed responses`);
  await page.addInitScript(() => {
    Math.random = () => window.wallpaperTestRandom ?? 0;
    // Keep a browser-side record of loads for the app's detached preload images.
    window.wallpaperTestLoads = {};
    window.Image = new Proxy(window.Image, {
      construct(target, args) {
        const image = Reflect.construct(target, args);
        image.addEventListener('load', () => {
          const path = new URL(image.src).pathname;
          window.wallpaperTestLoads[path] = (window.wallpaperTestLoads[path] ?? 0) + 1;
        });
        return image;
      },
    });
  });

  async function click(candidate, current = '', list = candidates) {
    const available = list.filter(({ path }) => path !== current);
    const index = available.indexOf(candidate);
    assert.ok(index >= 0);
    await page.evaluate(value => { window.wallpaperTestRandom = value; }, (index + 0.5) / available.length);
    const request = page.waitForRequest(request => pathname(request) === candidate.path);
    await trigger.click();
    await request;
  }

  async function expectImage(path, isDefault = false) {
    const selector = isDefault ? '.wallpaper picture img' : `.wallpaper > img[src="${path}"]`;
    await page.waitForFunction(({ selector, url }) => {
      const image = document.querySelector(selector);
      return image?.currentSrc === url && image.complete && image.naturalWidth > 0;
    }, { selector, url: origin + path });
    await page.locator(selector).evaluate(image => image.decode());
  }

  async function expectRandom(candidate) {
    await expectImage(candidate.path);
    await video.waitFor({ state: 'detached' });
    await restore.waitFor({ state: 'visible' });
    assert.equal((await restore.textContent()).trim(), '恢复默认');
    assert.equal(await notice.textContent(), '');
  }

  async function expectDefault(targetDevice) {
    await restore.waitFor({ state: 'detached' });
    await expectImage(home.defaultWallpaper[targetDevice].poster, true);
    await page.locator('.wallpaper > img').waitFor({ state: 'detached' });
    await video.waitFor({ state: 'attached' });
    assert.equal(await video.getAttribute('src'), home.defaultWallpaper[targetDevice].video);
    assert.equal(await trigger.isEnabled(), true);
    assert.equal(await trigger.getAttribute('aria-busy'), 'false');
    assert.equal(await notice.textContent(), '');
  }

  async function hold(candidate, current) {
    const response = Promise.withResolvers();
    fixture.delayed = { path: candidate.path, response };
    const loads = await page.evaluate(path => window.wallpaperTestLoads[path] ?? 0, candidate.path);
    await click(candidate, current);
    assert.equal(await trigger.isDisabled(), true);
    assert.equal(await trigger.getAttribute('aria-busy'), 'true');
    return async () => {
      response.resolve();
      await page.waitForFunction(({ path, loads }) => window.wallpaperTestLoads[path] > loads,
        { path: candidate.path, loads });
      // Let the browser deliver the late load and the UI process any resulting update.
      await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
      fixture.delayed = undefined;
    };
  }

  fixture.poster.resolve();
  await page.goto(origin, { waitUntil: 'commit' });
  await page.waitForFunction(() => document.querySelector('astro-island:not([ssr])'));
  await expectDefault(device);
  assert.deepEqual(fixture.requests.filter(randomPath), []);
  const initialVideo = await video.elementHandle();
  await click(first);
  await expectRandom(first);
  assert.equal(await initialVideo.evaluate(element => element.isConnected), false);

  const beforeFailure = fixture.requests.length;
  fixture.blocked = second.path;
  await click(second, first.path);
  await page.waitForFunction(() => document.querySelector('.wallpaper-notice')?.textContent === '这张壁纸暂时加载不了，再试一次吧');
  await expectImage(first.path);
  assert.equal(await page.locator(`.wallpaper img[src="${second.path}"]`).count(), 0);
  assert.equal(await restore.isVisible(), true);
  assert.deepEqual(fixture.requests.slice(beforeFailure).filter(randomPath), [second.path],
    'failed wallpaper triggered an unexpected fallback request');
  fixture.blocked = undefined;
  await click(second, first.path);
  await expectRandom(second);

  const releaseAfterRestore = await hold(restoreCandidate, second.path);
  const restoredVideo = page.waitForRequest(home.defaultWallpaper[device].video);
  await restore.click();
  await restoredVideo;
  await expectDefault(device);
  await releaseAfterRestore();
  await expectDefault(device);

  if (device === 'desktop') {
    const releaseAfterResize = await hold(resizeCandidate);
    const mobileVideo = page.waitForRequest(home.defaultWallpaper.mobile.video);
    await page.setViewportSize({ width: 390, height: 800 });
    await mobileVideo;
    await expectDefault('mobile');
    await releaseAfterResize();
    await expectDefault('mobile');
    const mobileCandidates = choices('mobile');
    await click(mobileCandidates[0], '', mobileCandidates);
    await expectRandom(mobileCandidates[0]);
    console.log('desktop → mobile: late desktop response ignored, mobile poster/video and next mobile wallpaper verified');
  }

  for (const { original } of [...candidates, ...choices('mobile')]) {
    if (original) assert.ok(!fixture.requests.includes(original), `requested replaced original: ${original}`);
  }
  const mapped = [first, second].find(candidate => candidate.original);
  console.log(`${device}: decoded ${first.path} and ${second.path}; failure preserved the background, retry worked, restore remounted video and ignored a late response`);
  console.log(mapped ? `${device}: mapped display verified; 0 requests for ${mapped.original}`
    : `${device}: no display mapping for this device; mapping check skipped`);
}

try {
  for (const [width, device] of [[1280, 'desktop'], [390, 'mobile']]) {
    await withPage(width, (page, fixture) => verifyFirstLoad(page, fixture, device));
    await withPage(width, (page, fixture) => verifySwitches(page, fixture, device));
  }
  console.log('Wallpaper browser checks passed with 0 pageerrors.');
} finally {
  await browser.close();
}
