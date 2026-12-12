// Use the same Playwright runtime as verify-blog-route-browser.mjs, after building dist.
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const runtime = process.env.BLOG_ROUTE_BROWSER_RUNTIME;
if (!runtime) throw new Error('Set BLOG_ROUTE_BROWSER_RUNTIME to the bundled node/node_modules directory');
const { chromium } = await import(pathToFileURL(resolve(runtime, 'playwright/index.mjs')).href);
const browser = await chromium.launch({ channel: process.env.BLOG_ROUTE_BROWSER_CHANNEL || 'msedge' });
const origin = 'http://127.0.0.1:4390';
try {
  for (const width of [1280, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 800 }, reducedMotion: 'no-preference' });
    page.setDefaultTimeout(8000);
    const poster = Promise.withResolvers();
    const video = Promise.withResolvers();
    const requests = [];
    await page.route('**/*', async route => {
      const url = new URL(route.request().url());
      requests.push(url.pathname);
      if (url.hostname === 'wallpapers.dcelysion.cn') {
        await video.promise;
        return route.abort();
      }
      if (url.origin !== origin) return route.abort();
      if (url.pathname.startsWith('/assets/wallpapers/')) await poster.promise;
      return route.fulfill({ path: resolve('dist', url.pathname === '/' ? 'index.html' : url.pathname.slice(1)) });
    });
    const first = page.waitForRequest('https://wallpapers.dcelysion.cn/**');
    await page.goto(origin, { waitUntil: 'commit' });
    const request = await first;
    const device = width <= 640 ? 'mobile' : 'desktop';
    assert.ok(request.url().includes('/' + device + '/'));
    assert.notEqual(await page.evaluate(() => document.readyState), 'complete');
    assert.deepEqual(requests.filter(path => path.endsWith('.webp') && path.includes('/wallpapers/')),
      ['/assets/wallpapers/elysia-' + device + '.webp']);
    poster.resolve();
    const music = page.waitForRequest(/\/music\.[^/]+\.js$/);
    assert.ok(!requests.some(path => path.startsWith('/_astro/music.')));
    video.resolve();
    await music;
    await page.locator('video').waitFor({ state: 'detached' });
    assert.equal(requests.filter(path => path.endsWith('.mp4')).length, 1);
    await page.close();
    console.log(device + ': video requested before load, correct poster, music available after video failure');
  }
} finally {
  await browser.close();
}
