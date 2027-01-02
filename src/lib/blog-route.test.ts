import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createHash } from 'node:crypto';
import { BlogRouter, BLOG_ROUTE_KEY, BLOG_ROUTE_VERSION, BLOG_ORIGINS, PROBE_BYTES, PROBE_PATH, PROBE_SHA256, VERSION_PATH, blogHref, chooseBlogSource, resolveBlogHref, usesManagedBlogRoute } from './blog-route';

const bytes = new Uint8Array(Buffer.concat(Array.from({ length: 1024 }, (_, counter) => createHash('sha256').update(`dcelysion.blog-route.probe-v1:${counter}`).digest())));
const digest = async (body: Uint8Array) => createHash('sha256').update(body).digest('hex');
const response = (body: Uint8Array = bytes, status = 200, headers: Record<string, string> = {}) => new Response(Uint8Array.from(body), { status, headers: { 'content-type': 'application/octet-stream', ...headers } });
const revision = 'a'.repeat(40);
const version = {
  schema: 1, sourceRevision: revision, releaseId: `blog-${revision}`, publicTreeSha256: 'b'.repeat(64),
  deploymentEligible: true, buildProvenance: 'github-actions',
  probe: { path: PROBE_PATH, bytes: PROBE_BYTES, sha256: PROBE_SHA256 },
};
const wait = (ms = 0) => new Promise<void>(resolve => setTimeout(resolve, ms));
function fixture(fetcher: typeof fetch, options: ConstructorParameters<typeof BlogRouter>[1] & { versionFetcher?: typeof fetch } = {}) {
  const stored = new Map<string, string>();
  const storage = () => ({ getItem: (key: string) => stored.get(key) ?? null, setItem: (key: string, value: string) => { stored.set(key, value); } });
  const { versionFetcher = async () => Response.json(version), ...dependencies } = options;
  const fetchRoutes: typeof fetch = (url, init) => String(url).endsWith(VERSION_PATH) ? versionFetcher(url, init) : fetcher(url, init);
  const router = new BlogRouter(true, { fetch: fetchRoutes, digest, storage, timeoutMs: 25, ...dependencies });
  return { router, stored, storage };
}
function hanging(): Promise<Response> { return new Promise(() => {}); }

test('probe fixture matches contract; exact 20% boundary and single/zero successes', async () => {
  assert.equal(await digest(bytes), PROBE_SHA256);
  const eo = { source: 'edgeone' as const, elapsed: 1000 };
  assert.equal(chooseBlogSource({ source: 'cloudflare', elapsed: 800 }, eo), 'cloudflare');
  assert.equal(chooseBlogSource({ source: 'cloudflare', elapsed: 801 }, eo), 'edgeone');
  assert.equal(chooseBlogSource({ source: 'cloudflare', elapsed: 900 }, undefined), 'cloudflare');
  assert.equal(chooseBlogSource(undefined, eo), 'edgeone');
  assert.equal(chooseBlogSource(), 'edgeone');
});
test('request allowlist/options and independent full-stream probe timing', async () => {
  let clockCalls = 0;
  const calls: { url: string; options?: RequestInit }[] = [];
  const { router } = fixture(async (url, options) => {
    calls.push({ url: String(url), options });
    return new Response(new ReadableStream({ start(controller) { controller.enqueue(bytes.slice(0, 100)); controller.enqueue(bytes.slice(100)); controller.close(); } }), { headers: { 'content-type': 'application/octet-stream' } });
  }, {
    timeoutMs: 250, now: () => [0, 8, 10, 100, 100][clockCalls++] ?? 100, digest,
    versionFetcher: async (url, options) => {
      calls.push({ url: String(url), options });
      await wait(String(url).startsWith(BLOG_ORIGINS.cloudflare) ? 20 : 0);
      return Response.json(version);
    },
  });
  const unmount = router.mount(() => {});
  await router.retest();
  assert.equal(router.snapshot.measured, true);
  assert.equal(router.snapshot.source, 'cloudflare'); // EOF at 8/10, despite validation finishing at 100.
  assert.deepEqual(calls.map(call => call.url), [PROBE_PATH, VERSION_PATH].flatMap(path => Object.values(BLOG_ORIGINS).map(origin => origin + path)));
  for (const { options } of calls) {
    assert.equal(options?.method, 'GET'); assert.equal(options?.credentials, 'omit'); assert.equal(options?.redirect, 'error'); assert.equal(options?.cache, 'no-store');
  }
  unmount();
});
test('valid but divergent versions favor the canonical domain even when its probe fails', async () => {
  for (const [overrides, canonicalProbeWorks] of [
    [{ sourceRevision: 'c'.repeat(40), releaseId: `blog-${'c'.repeat(40)}` }, true],
    [{ publicTreeSha256: 'd'.repeat(64) }, false],
  ] as const) {
    const { router } = fixture(async url => {
      if (String(url).startsWith(BLOG_ORIGINS.edgeone)) {
        if (!canonicalProbeWorks) throw new Error('probe failed');
        await wait(10);
      }
      return response();
    }, { versionFetcher: async url => Response.json(String(url).startsWith(BLOG_ORIGINS.cloudflare) ? { ...version, ...overrides } : version) });
    const unmount = router.mount(() => {}, { autoProbe: false });
    await router.probeOnce();
    assert.equal(router.snapshot.source, 'edgeone');
    router.select('cloudflare');
    assert.equal(router.snapshot.source, 'cloudflare');
    unmount();
  }
});
test('noncanonical origin must prove deployment, revision, tree and probe contract', async () => {
  const invalidVersions = [
    () => new Response(null, { status: 404 }),
    () => new Response('<html>'),
    () => Response.json({ ...version, schema: 2 }),
    () => Response.json({ ...version, deploymentEligible: false }),
    () => Response.json({ ...version, buildProvenance: 'unverified' }),
    () => Response.json({ ...version, releaseId: 'different-release' }),
    () => Response.json({ ...version, sourceRevision: 'a' }),
    () => Response.json({ ...version, publicTreeSha256: 123 }),
    () => Response.json({ ...version, probe: { ...version.probe, path: '/bad.bin' } }),
    () => Response.json({ ...version, probe: { ...version.probe, bytes: 10 } }),
    () => Response.json({ ...version, probe: { ...version.probe, sha256: 'a'.repeat(64) } }),
    () => Response.json({ ...version, extra: 'a'.repeat(8192) }),
  ];
  for (const invalid of invalidVersions) {
    const { router } = fixture(async url => {
      if (String(url).startsWith(BLOG_ORIGINS.edgeone)) throw new Error('offline');
      return response();
    }, { versionFetcher: async url => String(url).startsWith(BLOG_ORIGINS.cloudflare) ? invalid() : new Response(null, { status: 503 }) });
    const unmount = router.mount(() => {}, { autoProbe: false });
    await router.probeOnce();
    assert.equal(router.snapshot.source, 'edgeone');
    assert.equal(router.snapshot.measured, false);
    unmount();
  }
});
test('valid alternate remains available during a canonical outage and shares the deadline', async () => {
  const canonicalSignals: AbortSignal[] = [];
  const withOutage: typeof fetch = async (url, init) => {
    if (String(url).startsWith(BLOG_ORIGINS.cloudflare)) return String(url).endsWith(VERSION_PATH) ? Response.json(version) : response();
    canonicalSignals.push(init!.signal!);
    return hanging();
  };
  const { router } = fixture(withOutage, { versionFetcher: withOutage });
  const unmount = router.mount(() => {}, { autoProbe: false });
  await router.probeOnce();
  assert.equal(router.snapshot.source, 'cloudflare');
  assert.equal(canonicalSignals.length, 2);
  assert.ok(canonicalSignals.every(signal => signal.aborted));
  unmount();
});
test('canonical probe success without usable metadata keeps traffic on the canonical origin', async () => {
  const { router } = fixture(async url => {
    if (String(url).startsWith(BLOG_ORIGINS.edgeone)) await wait(10);
    return response();
  }, { versionFetcher: async url => String(url).startsWith(BLOG_ORIGINS.cloudflare) ? Response.json(version) : new Response(null, { status: 503 }) });
  const unmount = router.mount(() => {}, { autoProbe: false });
  await router.probeOnce();
  assert.equal(router.snapshot.source, 'edgeone');
  unmount();
});
test('single success survives peer failure or timeout, including nonsettling transport', async () => {
  for (const success of ['cloudflare', 'edgeone'] as const) {
    for (const timeout of [false, true]) {
      const { router } = fixture(async url => String(url).startsWith(BLOG_ORIGINS[success]) ? response() : timeout ? hanging() : Promise.reject(new Error('offline')));
      const unmount = router.mount(() => {}); await router.retest();
      assert.equal(router.snapshot.source, success); assert.equal(router.snapshot.measured, true); unmount();
    }
  }
});
test('both failures stay on EdgeOne and retry only once after cooldown', async () => {
  let calls = 0;
  const { router } = fixture(async () => { calls++; throw new Error('offline'); }, { retryDelayMs: 1 });
  const unmount = router.mount(() => {}, { autoProbe: false }); await router.probeOnce();
  assert.equal(router.snapshot.source, 'edgeone'); assert.equal(router.snapshot.measured, false);
  assert.equal(calls, 2);
  await wait(10);
  unmount(); const unmountAgain = router.mount(() => {}); await wait(10);
  assert.equal(calls, 4); unmountAgain();
});
test('wrong status/MIME/hash/size/length/compression and never-ending body are rejected', async () => {
  const bad = [
    () => response(bytes, 404), () => response(bytes, 200, { 'content-type': 'text/html' }),
    () => response(new Uint8Array(32768)), () => response(bytes.slice(1)),
    () => response(new Uint8Array(32769)), () => response(bytes, 200, { 'content-length': '32769' }),
    () => response(bytes, 200, { 'content-encoding': 'gzip' }),
    () => new Response(new ReadableStream({ start(c) { c.enqueue(bytes); } }), { headers: { 'content-type': 'application/octet-stream' } }),
  ];
  for (const make of bad) {
    const { router } = fixture(async () => make()); const unmount = router.mount(() => {});
    await router.retest(); assert.equal(router.snapshot.measured, false); assert.equal(router.snapshot.source, 'edgeone'); unmount();
  }
});
test('hard deadline retains verified side and ignores hash completing after deadline', async () => {
  let resolveHash!: (hash: string) => void; let hashes = 0;
  const { router } = fixture(async () => response(), { digest: async () => ++hashes === 1 ? PROBE_SHA256 : new Promise<string>(resolve => { resolveHash = resolve; }) });
  const unmount = router.mount(() => {}); await router.retest();
  assert.equal(router.snapshot.source, 'cloudflare'); assert.equal(router.snapshot.measured, true);
  resolveHash(PROBE_SHA256); await wait(); assert.equal(router.snapshot.source, 'cloudflare'); unmount();
});
test('storage exceptions use tab memory; same callback mounts deduplicate and last unmount aborts', async () => {
  let calls = 0; const signals: AbortSignal[] = [];
  const { router } = fixture(async (_url, init) => { calls++; signals.push(init!.signal!); return hanging(); }, { storage: () => { throw new Error('SecurityError'); } });
  const callback = () => {}; const first = router.mount(callback), second = router.mount(callback);
  await wait(5); assert.equal(calls, 2); first(); assert.equal(signals.some(signal => signal.aborted), false);
  second(); assert.equal(signals.every(signal => signal.aborted), true);
  const third = router.mount(callback); await wait(5); assert.equal(calls, 2); assert.equal(router.snapshot.status, 'ready'); third();
});
test('read works but write quota failure still reuses in-memory result', async () => {
  let calls = 0;
  const { router } = fixture(async () => { calls++; return response(); }, { storage: () => ({ getItem: () => null, setItem: () => { throw new Error('QuotaExceededError'); } }) });
  const unmount = router.mount(() => {}); await router.retest(); unmount();
  const again = router.mount(() => {}); await wait(5); assert.equal(calls, 2); assert.equal(router.snapshot.measured, true); again();
});
test('old pending refresh consumes attempt; invalid version/source never supplies arbitrary URL', async () => {
  for (const invalid of [false, true]) {
    let calls = 0;
    const { router, stored } = fixture(async () => { calls++; return response(); });
    stored.set(BLOG_ROUTE_KEY, JSON.stringify({ version: invalid ? 'old-version' : BLOG_ROUTE_VERSION, mode: 'auto', source: invalid ? 'https://evil.test' : 'cloudflare', automaticSource: 'cloudflare', status: 'pending', measured: false }));
    const unmount = router.mount(() => {}); await wait(10);
    assert.equal(calls, invalid ? 2 : 0); if (!invalid) { assert.equal(router.snapshot.source, 'edgeone'); await router.retest(); assert.equal(calls, 2); }
    assert.ok(Object.values(BLOG_ORIGINS).some(origin => blogHref(router.snapshot.source).startsWith(origin))); unmount();
  }
});
test('manual selection and new round invalidate old hash; auto reuses recommendation', async () => {
  let oldHash!: (hash: string) => void; let hold = true; let calls = 0;
  const { router } = fixture(async () => { calls++; return response(); }, { digest: async () => hold ? new Promise<string>(resolve => { oldHash = resolve; }) : PROBE_SHA256 });
  const unmount = router.mount(() => {}); const old = router.retest(); await wait(1);
  router.select('cloudflare'); oldHash(PROBE_SHA256); await old; await wait();
  assert.equal(router.snapshot.mode, 'manual'); assert.equal(router.snapshot.source, 'cloudflare');
  router.select('auto'); assert.equal(router.snapshot.source, 'edgeone'); assert.equal(calls, 2);
  hold = false; await router.retest(); assert.equal(calls, 4); assert.equal(router.snapshot.mode, 'auto'); unmount();
});
test('cancelled round cannot overwrite fresh round or unmounted state', async () => {
  const resolvers: ((value: Response) => void)[] = []; let calls = 0;
  const { router } = fixture(async () => ++calls <= 2 ? new Promise<Response>(resolve => resolvers.push(resolve)) : response());
  const unmount = router.mount(() => {}); const old = router.retest(); await wait(1);
  await router.retest(); const expected = router.snapshot;
  resolvers.forEach(resolve => resolve(response())); await old; await wait(); assert.deepEqual(router.snapshot, expected); unmount();
});
test('production disabled starts no traffic, even explicit retest; href is always EdgeOne canonical before results', async () => {
  let calls = 0;
  const router = new BlogRouter(false, { fetch: async () => { calls++; return response(); }, storage: () => { throw new Error('blocked'); } });
  const unmount = router.mount(() => {}); await wait(5); await router.retest();
  assert.equal(calls, 0); assert.equal(blogHref(router.snapshot.source), 'https://blog.dcelysion.cn/'); unmount();
});
test('deferred mount waits for probeOnce and respects custom external blogUrl', async () => {
  let calls = 0;
  const { router } = fixture(async () => { calls++; return response(); });
  const unmount = router.mount(() => {}, { autoProbe: false });
  await wait(10);
  assert.equal(calls, 0);
  await router.probeOnce();
  await router.probeOnce();
  assert.equal(calls, 2);
  assert.equal(usesManagedBlogRoute('https://blog.dcelysion.cn/'), true);
  assert.equal(usesManagedBlogRoute('https://blog.elysion.moe/'), true);
  assert.equal(usesManagedBlogRoute('https://custom.example.com/blog'), false);
  assert.equal(resolveBlogHref('https://blog.dcelysion.cn/', 'cloudflare'), 'https://blog.elysion.moe/');
  assert.equal(resolveBlogHref('https://custom.example.com/blog', 'cloudflare'), 'https://custom.example.com/blog');
  assert.equal(blogHref('edgeone', '/music/'), 'https://blog.dcelysion.cn/music/');
  assert.equal(blogHref('cloudflare', 'music/'), 'https://blog.elysion.moe/music/');
  assert.equal(resolveBlogHref('https://blog.dcelysion.cn/', 'cloudflare', '/music/'), 'https://blog.elysion.moe/music/');
  assert.equal(resolveBlogHref('https://custom.example.com/blog', 'cloudflare', '/music/'), 'https://custom.example.com/blog/music/');
  unmount();
});
