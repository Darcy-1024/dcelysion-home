// This switch is deliberately independent of media routing and entry visibility.
export const BLOG_ROUTE_ENABLED = true;
export const BLOG_ROUTE_KEY = 'dcelysion.blog-route.v1';
export const BLOG_ROUTE_VERSION = 'probe-v1-32k-policy-v3';
export const BLOG_ORIGINS = {
  cloudflare: 'https://blog.elysion.moe',
  edgeone: 'https://blog.dcelysion.cn',
} as const;
export const PROBE_PATH = '/__route/probe-v1.bin';
export const VERSION_PATH = '/__route/version.json';
export const PROBE_BYTES = 32768;
export const PROBE_SHA256 = '9ab5674dfb044ce308d393fc756a895a5808b8651dc9b5c6c506886369559d26';
export type BlogSource = keyof typeof BLOG_ORIGINS;
export type BlogMode = 'auto' | 'manual';
export interface BlogRouteState {
  version: typeof BLOG_ROUTE_VERSION;
  mode: BlogMode;
  source: BlogSource;
  automaticSource: BlogSource;
  status: 'pending' | 'ready';
  measured: boolean;
}
export interface ProbeResult { source: BlogSource; elapsed: number }
interface BlogVersion { sourceRevision: string; publicTreeSha256: string }
const VERSION_BYTES_LIMIT = 8192;
interface Dependencies {
  fetch: typeof fetch;
  now: () => number;
  digest: (bytes: Uint8Array<ArrayBuffer>) => Promise<string>;
  storage: () => Pick<Storage, 'getItem' | 'setItem'>;
  timeoutMs: number;
  retryDelayMs: number;
}
const initialState = (): BlogRouteState => ({ version: BLOG_ROUTE_VERSION, mode: 'auto', source: 'edgeone', automaticSource: 'edgeone', status: 'ready', measured: false });
const isSource = (value: unknown): value is BlogSource => value === 'cloudflare' || value === 'edgeone';
export function blogHref(source: BlogSource, path = '/'): string {
  const normalized = path.startsWith('/') ? path : `/${path}`;
  return `${BLOG_ORIGINS[source]}${normalized}`;
}
export function usesManagedBlogRoute(configuredUrl?: string): boolean {
  if (!configuredUrl?.trim()) return true;
  try {
    const origin = new URL(configuredUrl).origin;
    return origin === BLOG_ORIGINS.cloudflare || origin === BLOG_ORIGINS.edgeone;
  } catch {
    return true;
  }
}
export function resolveBlogHref(configuredUrl: string | undefined, source: BlogSource, path = '/'): string {
  if (usesManagedBlogRoute(configuredUrl)) return blogHref(source, path);
  const trimmed = configuredUrl!.trim();
  if (path === '/' || !path) return trimmed;
  try {
    const base = trimmed.endsWith('/') ? trimmed : `${trimmed}/`;
    return new URL(path.replace(/^\/+/, ''), base).href;
  } catch {
    return trimmed;
  }
}
export function chooseBlogSource(cf?: ProbeResult, eo?: ProbeResult): BlogSource {
  if (!eo) return cf ? 'cloudflare' : 'edgeone';
  return cf && cf.elapsed <= eo.elapsed * 0.8 ? 'cloudflare' : 'edgeone';
}
const defaults: Dependencies = {
  fetch: (...args) => globalThis.fetch(...args),
  now: () => performance.now(),
  digest: async bytes => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), byte => byte.toString(16).padStart(2, '0')).join(''),
  storage: () => sessionStorage,
  timeoutMs: 2500,
  retryDelayMs: 10000,
};
// Also bounds injected/failed transports that do not settle on abort.
function abortable<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    const abort = () => reject(new Error('Probe cancelled'));
    if (signal.aborted) { abort(); return; }
    signal.addEventListener('abort', abort, { once: true });
    promise.then(resolve, reject).finally(() => signal.removeEventListener('abort', abort));
  });
}
function fetchRoute(deps: Dependencies, source: BlogSource, path: string, signal: AbortSignal) {
  return abortable(deps.fetch(`${BLOG_ORIGINS[source]}${path}`, {
    method: 'GET', credentials: 'omit', redirect: 'error', cache: 'no-store', signal,
  }), signal);
}
function contentType(response: Response) {
  return response.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
}
async function probe(source: BlogSource, controller: AbortController, started: number, deadline: number, deps: Dependencies, bodyDone: () => void): Promise<ProbeResult> {
  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
  let complete = false;
  try {
    const response = await fetchRoute(deps, source, PROBE_PATH, controller.signal);
    reader = response.body?.getReader();
    if (response.status !== 200 || contentType(response) !== 'application/octet-stream') throw new Error('Invalid probe response');
    const length = response.headers.get('content-length');
    const encoding = response.headers.get('content-encoding');
    if ((length !== null && length !== String(PROBE_BYTES)) || (encoding && encoding.toLowerCase() !== 'identity') || !response.body) throw new Error('Invalid probe body');
    if (!reader) throw new Error('Missing probe stream');
    const bytes = new Uint8Array(PROBE_BYTES);
    let size = 0;
    for (;;) {
      const { done, value } = await abortable(reader.read(), controller.signal);
      if (done) break;
      if (size + value.byteLength > PROBE_BYTES) throw new Error('Oversized probe');
      bytes.set(value, size); size += value.byteLength;
    }
    const finished = deps.now(); // Includes stream EOF, excludes SHA-256 work.
    if (size !== PROBE_BYTES || finished > deadline || controller.signal.aborted) throw new Error('Incomplete or late probe');
    complete = true;
    bodyDone(); // Shared deadline cancels only bodies still pending, never completed bodies.
    if (await deps.digest(bytes) !== PROBE_SHA256) throw new Error('Probe hash mismatch');
    return { source, elapsed: Math.max(0, finished - started) };
  } finally {
    bodyDone();
    if (!complete) { controller.abort(); void reader?.cancel().catch(() => {}); }
    else reader?.releaseLock();
  }
}

async function readVersion(source: BlogSource, controller: AbortController, deps: Dependencies): Promise<BlogVersion | 'invalid' | undefined> {
  const response = await fetchRoute(deps, source, VERSION_PATH, controller.signal);
  if (response.status !== 200) {
    void response.body?.cancel().catch(() => {});
    return response.status === 404 || response.status >= 500 ? undefined : 'invalid';
  }
  if (contentType(response) !== 'application/json' || Number(response.headers.get('content-length')) > VERSION_BYTES_LIMIT) {
    void response.body?.cancel().catch(() => {});
    return 'invalid';
  }
  const reader = response.body?.getReader();
  if (!reader) return 'invalid';
  const bytes = new Uint8Array(VERSION_BYTES_LIMIT);
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await abortable(reader.read(), controller.signal);
      if (done) break;
      if (size + value.byteLength > bytes.length) return 'invalid';
      bytes.set(value, size);
      size += value.byteLength;
    }
    const version = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, size)));
    if (version?.schema !== 1 || version.deploymentEligible !== true || version.buildProvenance !== 'github-actions'
      || typeof version.sourceRevision !== 'string' || !/^[a-f0-9]{40}$/.test(version.sourceRevision)
      || version.releaseId !== `blog-${version.sourceRevision}`
      || typeof version.publicTreeSha256 !== 'string' || !/^[a-f0-9]{64}$/.test(version.publicTreeSha256)
      || version.probe?.path !== PROBE_PATH || version.probe.bytes !== PROBE_BYTES || version.probe.sha256 !== PROBE_SHA256) return 'invalid';
    return { sourceRevision: version.sourceRevision, publicTreeSha256: version.publicTreeSha256 };
  } catch {
    return 'invalid';
  } finally {
    void reader.cancel().catch(() => {});
  }
}

export class BlogRouter {
  private deps: Dependencies;
  private state = initialState();
  private loaded = false;
  private attempted = false;
  private retried = false;
  private listeners = new Set<(state: BlogRouteState) => void>();
  private generation = 0;
  private cancelRound: (() => void) | undefined;
  private scheduled: ReturnType<typeof setTimeout> | undefined;
  constructor(private enabled = false, deps: Partial<Dependencies> = {}) { this.deps = { ...defaults, ...deps }; }
  get snapshot(): BlogRouteState { return { ...this.state }; }
  private save() {
    try { this.deps.storage().setItem(BLOG_ROUTE_KEY, JSON.stringify(this.state)); } catch { /* Tab-memory fallback. */ }
    for (const listener of this.listeners) listener(this.snapshot);
  }
  private load() {
    if (this.loaded) return;
    this.loaded = true;
    try {
      const raw = this.deps.storage().getItem(BLOG_ROUTE_KEY);
      if (!raw) return;
      const value = JSON.parse(raw);
      if (value?.version !== BLOG_ROUTE_VERSION || !isSource(value.source) || !isSource(value.automaticSource) || !['auto', 'manual'].includes(value.mode) || !['pending', 'ready'].includes(value.status) || typeof value.measured !== 'boolean') return;
      this.attempted = true;
      this.state = value.status === 'pending' ? initialState() : { version: BLOG_ROUTE_VERSION, mode: value.mode, source: value.source, automaticSource: value.automaticSource, status: 'ready', measured: value.measured };
      if (value.status === 'pending') this.save();
    } catch { /* Invalid storage is treated as absent. */ }
  }
  mount(listener: (state: BlogRouteState) => void, options: { autoProbe?: boolean } = {}): () => void {
    this.load();
    // Wrap subscriptions so repeated use of the same callback still has separate leases.
    const subscription = (state: BlogRouteState) => listener(state);
    this.listeners.add(subscription); listener(this.snapshot);
    if (options.autoProbe !== false && this.enabled && !this.attempted && this.scheduled === undefined) {
      this.scheduled = setTimeout(() => { this.scheduled = undefined; void this.retest(); }, 0);
    }
    let disposed = false;
    return () => {
      if (disposed) return; disposed = true;
      this.listeners.delete(subscription);
      if (!this.listeners.size) {
        clearTimeout(this.scheduled); this.scheduled = undefined;
        this.invalidate();
        if (this.state.status === 'pending') { this.state.status = 'ready'; this.save(); }
      }
    };
  }
  async probeOnce(): Promise<void> {
    if (!this.enabled || this.attempted || !this.listeners.size) return;
    await this.retest();
  }
  private invalidate() { this.generation++; this.cancelRound?.(); this.cancelRound = undefined; }
  select(mode: 'auto' | BlogSource) {
    clearTimeout(this.scheduled); this.scheduled = undefined;
    this.invalidate(); this.attempted = true;
    this.state = { ...this.state, mode: mode === 'auto' ? 'auto' : 'manual', source: mode === 'auto' ? this.state.automaticSource : mode, status: 'ready' };
    this.save();
  }
  async retest(): Promise<void> {
    if (!this.enabled || !this.listeners.size) return;
    clearTimeout(this.scheduled); this.scheduled = undefined;
    this.invalidate(); this.attempted = true;
    const generation = this.generation;
    this.state = { ...initialState(), status: 'pending' }; this.save();
    const started = this.deps.now(), deadline = started + this.deps.timeoutMs;
    const pending = new Set<AbortController>();
    const controllers = new Set<AbortController>();
    let finish!: () => void;
    const stopped = new Promise<void>(resolve => { finish = resolve; });
    let closed = false;
    const probes: Partial<Record<BlogSource, ProbeResult>> = {};
    const versions: Partial<Record<BlogSource, BlogVersion | 'invalid'>> = {};
    const timer = setTimeout(() => { closed = true; for (const controller of pending) controller.abort(); finish(); }, this.deps.timeoutMs);
    this.cancelRound = () => { closed = true; clearTimeout(timer); controllers.forEach(controller => controller.abort()); finish(); };
    const run = <T>(request: (controller: AbortController, bodyDone: () => void) => Promise<T>, accept: (result: T) => void) => {
      const controller = new AbortController();
      controllers.add(controller);
      pending.add(controller);
      const bodyDone = () => pending.delete(controller);
      return request(controller, bodyDone).then(result => {
        if (!closed && this.deps.now() <= deadline) accept(result);
      }, () => {}).finally(bodyDone);
    };
    const sources = ['cloudflare', 'edgeone'] as const;
    const tasks = sources.map(source => run(
      (controller, bodyDone) => probe(source, controller, started, deadline, this.deps, bodyDone),
      result => { probes[source] = result; },
    ));
    tasks.push(...sources.map(source => run(
      controller => readVersion(source, controller, this.deps),
      result => { versions[source] = result; },
    )));
    await Promise.race([Promise.all(tasks), stopped]);
    closed = true;
    clearTimeout(timer);
    if (generation !== this.generation) return;
    this.cancelRound = undefined;
    const { cloudflare: cf, edgeone: eo } = probes;
    const { cloudflare: cfVersion, edgeone: eoVersion } = versions;
    const sameRelease = typeof cfVersion === 'object' && typeof eoVersion === 'object'
      && cfVersion.sourceRevision === eoVersion.sourceRevision && cfVersion.publicTreeSha256 === eoVersion.publicTreeSha256;
    const canonicalUnavailable = !eo && eoVersion === undefined;
    const eligibleCf = typeof cfVersion === 'object' && (sameRelease || canonicalUnavailable) ? cf : undefined;
    const source = chooseBlogSource(eligibleCf, eo);
    if (!eligibleCf && !eo && !this.retried) {
      this.scheduled = setTimeout(() => {
        this.scheduled = undefined;
        this.retried = true;
        void this.retest();
      }, this.deps.retryDelayMs);
    }
    this.state = { ...initialState(), source, automaticSource: source, measured: !!(eligibleCf || eo) }; this.save();
  }
}
let clientRouter: BlogRouter | undefined;
export function getBlogRouter(): BlogRouter {
  // Called only from onMount; no shared server-rendered visitor state.
  return clientRouter ??= new BlogRouter(BLOG_ROUTE_ENABLED);
}
