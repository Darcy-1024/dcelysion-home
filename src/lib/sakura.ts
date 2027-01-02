/**
 * 樱花花瓣飘落、鼠标拂动与点击迸发特效（移植自 DcElysion 博客）。
 * 零外部图片请求：预渲染 4 组粉白渐变矢量花瓣精灵，尊重 prefers-reduced-motion 与页面可见性。
 */

const PETAL_VIEWBOX = { width: 20, height: 24 } as const;
const PETAL_PATH_D =
  'M10 23.6C4.8 19.9.9 13.8 1.6 7.8 2.2 3.4 5.5.8 8.6 1.5L10 4.2l1.4-2.7c3.1-.7 6.4 1.9 7 6.3.7 6-3.2 12.1-8.4 15.8Z';

const PETAL_PALETTE: ReadonlyArray<readonly [tip: string, base: string]> = [
  ['#ffe8ef', '#ff9ebd'],
  ['#fff4f8', '#ffb8ce'],
  ['#ffdbe7', '#f586a2'],
  ['#fff9fb', '#ffc9d8'],
];

const PETAL_MASK_URL = `url("data:image/svg+xml,${encodeURIComponent(
  `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 ${PETAL_VIEWBOX.width} ${PETAL_VIEWBOX.height}'><path d='${PETAL_PATH_D}'/></svg>`,
)}")`;

const SPRITE_UNIT = 3;
const BRUSH_RADIUS = 132;
const BOTTOM_FADE = 90;
const MAX_PUSH = 280;
const POINTER_FRESH_MS = 120;

const INTERACTIVE_SELECTOR = 'a[href], button, [role="button"], .avatar-orbit';
const EXCLUDED_SELECTOR = 'input, textarea, select, [contenteditable="true"], .immersive-backdrop, .panel-backdrop';
const BUTTON_BURST_COUNT = 7;
const AMBIENT_BURST_COUNT = 4;
const SAMPLE_MS = 1000 / 30;

const rand = (min: number, max: number) => min + Math.random() * (max - min);
const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));
const smoothstep = (t: number) => t * t * (3 - 2 * t);

interface Petal {
  x: number;
  y: number;
  fall: number;
  size: number;
  depth: number;
  rotation: number;
  spin: number;
  flip: number;
  flipSpeed: number;
  sway: number;
  swaySpeed: number;
  swayAmp: number;
  sprite: number;
  alpha: number;
  life: number;
  pushX: number;
  pushY: number;
}

function createPetalSprites(scale: number): HTMLCanvasElement[] {
  const path = new Path2D(PETAL_PATH_D);
  const w = Math.ceil(PETAL_VIEWBOX.width * scale);
  const h = Math.ceil(PETAL_VIEWBOX.height * scale);

  return PETAL_PALETTE.map(([tip, base]) => {
    const surface = document.createElement('canvas');
    surface.width = w;
    surface.height = h;
    const ctx = surface.getContext('2d');
    if (!ctx) return surface;
    ctx.scale(scale, scale);
    const grad = ctx.createLinearGradient(10, 0, 10, PETAL_VIEWBOX.height);
    grad.addColorStop(0, tip);
    grad.addColorStop(1, base);
    ctx.fillStyle = grad;
    ctx.fill(path);
    return surface;
  });
}

function sampleFlight(
  x: number,
  y: number,
  depth: number,
  gentle: boolean,
): { keyframes: Keyframe[]; duration: number } {
  const angle = gentle
    ? rand(0, Math.PI * 2)
    : -Math.PI / 2 + rand(-1.25, 1.25);
  const speed = (gentle ? rand(85, 175) : rand(165, 320)) * (0.75 + depth * 0.25);
  const drag = gentle ? rand(2.8, 3.8) : rand(3.6, 4.6);
  const terminal = gentle ? rand(58, 92) : rand(88, 122);
  const duration = gentle ? rand(980, 1360) : rand(1000, 1340);

  const swayAmp = gentle ? rand(7, 15) : rand(5, 12);
  const swayFreq = rand(4.2, 7.2);
  const swayPhase = rand(0, Math.PI * 2);
  const flipFreq = rand(5.5, 9.8);
  const flipPhase = rand(0, Math.PI * 2);
  const spin = rand(130, 340) * (Math.random() < 0.5 ? -1 : 1);
  const startRot = rand(0, 360);
  const maxOpacity = gentle ? 0.85 : 1;

  let px = x + rand(-3, 3);
  let py = y + rand(-3, 3);
  let vx = Math.cos(angle) * speed;
  let vy = Math.sin(angle) * speed - (gentle ? 24 : 0);

  const steps = Math.ceil(duration / SAMPLE_MS);
  const dt = duration / steps / 1000;
  const keyframes: Keyframe[] = [];

  for (let i = 0; i <= steps; i++) {
    const t = i * dt;
    const progress = i / steps;
    const pop = 1 - (1 - Math.min(1, t / 0.18)) ** 3;
    const scale = (0.35 + 0.65 * pop) * (1 - 0.18 * progress) * (0.7 + depth * 0.3);
    const cos = Math.cos(flipPhase + flipFreq * t);
    const flipX = Math.sign(cos || 1) * Math.max(Math.abs(cos), 0.14);
    const drift = Math.sin(swayPhase + swayFreq * t) * swayAmp * (1 - Math.exp(-3 * t));
    const rotDeg = startRot + (spin * (1 - Math.exp(-1.4 * t))) / 1.4;
    const opacity = (progress < 0.42 ? 1 : 1 - smoothstep((progress - 0.42) / 0.58)) * maxOpacity;

    keyframes.push({
      transform: `translate(${(px + drift).toFixed(1)}px, ${py.toFixed(1)}px) rotate(${rotDeg.toFixed(1)}deg) scale(${(scale * flipX).toFixed(3)}, ${scale.toFixed(3)})`,
      opacity: opacity.toFixed(3),
    });

    const decay = Math.exp(-drag * dt);
    px += (vx * (1 - decay)) / drag;
    py += terminal * dt + ((vy - terminal) * (1 - decay)) / drag;
    vx *= decay;
    vy = terminal + (vy - terminal) * decay;
  }

  return { keyframes, duration };
}

export interface SakuraHandle {
  setPaused: (paused: boolean) => void;
  stop: () => void;
}

export function startSakura(): SakuraHandle {
  document.getElementById('canvas_sakura')?.remove();
  document.getElementById('sakura-burst-layer')?.remove();

  const canvas = document.createElement('canvas');
  canvas.id = 'canvas_sakura';
  canvas.setAttribute('aria-hidden', 'true');
  canvas.style.cssText = [
    'position:fixed',
    'inset:0',
    'width:100vw',
    'height:100vh',
    'pointer-events:none',
    'z-index:20',
    'transform:translateZ(0)',
    'opacity:0',
    'transition:opacity 650ms cubic-bezier(0.25,1,0.5,1)',
  ].join(';');
  document.body.appendChild(canvas);

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    canvas.remove();
    return { setPaused: () => {}, stop: () => {} };
  }

  const isCoarse = () => window.matchMedia?.('(pointer: coarse)').matches ?? false;

  let sprites: HTMLCanvasElement[] = [];
  let petals: Petal[] = [];
  let width = 0;
  let height = 0;
  let dpr = 1;
  let coarse = false;
  let clock = 0;
  let lastFrame = 0;
  let rafId: number | null = null;
  let resizeRaf: number | null = null;
  let pointerRaf: number | null = null;
  let stopped = false;
  let paused = false;

  const pointer = { x: -9999, y: -9999, vx: 0, vy: 0, time: 0 };
  let lastPx = 0;
  let lastPy = 0;
  let lastPTime = 0;
  let pendingBrush: { x: number; y: number; vx: number; vy: number } | null = null;

  let burstLayer: HTMLDivElement | null = null;
  const flights = new Set<Animation>();

  const spawn = (scatter: boolean): Petal => {
    const depth = rand(0.45, 1);
    const sizeScale = rand(0.62, 1.08);
    return {
      x: rand(-40, width + 40),
      y: scatter ? rand(-40, height * 0.92) : rand(-80, -18),
      fall: rand(22, 42),
      size: sizeScale * (0.55 + depth * 0.5),
      depth,
      rotation: rand(0, Math.PI * 2),
      spin: rand(-1.1, 1.1),
      flip: rand(0, Math.PI * 2),
      flipSpeed: rand(1.15, 2.5),
      sway: rand(0, Math.PI * 2),
      swaySpeed: rand(0.6, 1.35),
      swayAmp: rand(10, 26),
      sprite: Math.floor(rand(0, PETAL_PALETTE.length)),
      alpha: rand(0.28, 0.78) * (0.58 + depth * 0.42),
      life: scatter ? rand(0.25, 1) : 0,
      pushX: 0,
      pushY: 0,
    };
  };

  const resize = () => {
    const nextW = Math.max(1, Math.round(window.innerWidth));
    const nextH = Math.max(1, Math.round(window.innerHeight));
    const nextDpr = clamp(window.devicePixelRatio || 1, 1, 2);
    const nextCoarse = isCoarse();
    const dprChanged = Math.abs(nextDpr - dpr) > 0.01;
    const first = width === 0;
    if (nextW === width && nextH === height && !dprChanged && nextCoarse === coarse) return;

    width = nextW;
    height = nextH;
    dpr = nextDpr;
    coarse = nextCoarse;
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);

    if (!sprites.length || dprChanged) {
      sprites = createPetalSprites(SPRITE_UNIT * dpr);
    }

    const areaCount = Math.round((width * height) / (coarse ? 46000 : 34000));
    const target = clamp(areaCount, 10, coarse ? 15 : 24);
    while (petals.length < target) petals.push(spawn(first));
    if (petals.length > target) petals.length = target;
  };

  const step = (now: number) => {
    if (stopped) return;
    const dt = Math.min(0.05, Math.max(0.001, (now - lastFrame) / 1000));
    lastFrame = now;
    clock += dt;

    const breeze = 13 + Math.sin(clock * 0.13) * 9 + Math.sin(clock * 0.37) * 3.5;
    const fresh = pointer.time !== 0 && now - pointer.time < POINTER_FRESH_MS;
    const decay = Math.exp(-2.6 * dt);

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    const halfW = (-PETAL_VIEWBOX.width * SPRITE_UNIT * dpr) / 2;
    const halfH = (-PETAL_VIEWBOX.height * SPRITE_UNIT * dpr) / 2;

    for (const petal of petals) {
      if (fresh) {
        const dx = petal.x - pointer.x;
        const dy = petal.y - pointer.y;
        const dist = Math.hypot(dx, dy);
        if (dist < BRUSH_RADIUS) {
          const falloff = 1 - dist / BRUSH_RADIUS;
          const strength = falloff * 0.022;
          petal.pushX = clamp(petal.pushX + pointer.vx * strength, -MAX_PUSH, MAX_PUSH);
          petal.pushY = clamp(petal.pushY + pointer.vy * strength, -MAX_PUSH, MAX_PUSH);
          petal.flip += falloff * 1.5 * dt;
        }
      }

      petal.pushX *= decay;
      petal.pushY *= decay;
      petal.sway += petal.swaySpeed * dt;
      petal.flip += petal.flipSpeed * dt;
      petal.rotation += petal.spin * dt;
      petal.x += (breeze * petal.depth + Math.cos(petal.sway) * petal.swayAmp + petal.pushX) * dt;
      petal.y += (petal.fall * petal.depth + Math.sin(petal.sway * 0.5) * 6 + petal.pushY) * dt;
      petal.life = Math.min(1, petal.life + dt / 1.35);

      if (petal.y > height + 32 || petal.x > width + 64 || petal.x < -80) {
        Object.assign(petal, spawn(false));
        petal.x = rand(-60, width * 0.92);
      }

      const sprite = sprites[petal.sprite];
      if (!sprite) continue;
      const fadeOut = clamp((height - petal.y) / BOTTOM_FADE, 0, 1);
      const alpha = petal.alpha * petal.life * fadeOut;
      if (alpha <= 0.01) continue;

      const squash = 0.24 + 0.76 * Math.abs(Math.cos(petal.flip));
      const scale = petal.size / SPRITE_UNIT;
      const cos = Math.cos(petal.rotation);
      const sin = Math.sin(petal.rotation);

      ctx.globalAlpha = alpha;
      ctx.setTransform(
        cos * scale,
        sin * scale,
        -sin * scale * squash,
        cos * scale * squash,
        petal.x * dpr,
        petal.y * dpr,
      );
      ctx.drawImage(sprite, halfW, halfH);
    }
    ctx.globalAlpha = 1;

    rafId = requestAnimationFrame(step);
  };

  const startLoop = () => {
    if (stopped || paused || rafId !== null) return;
    lastFrame = performance.now();
    rafId = requestAnimationFrame(step);
  };

  const cancelLoop = () => {
    if (rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
  };

  const clearBursts = () => {
    for (const f of flights) f.cancel();
    flights.clear();
    burstLayer?.replaceChildren();
  };

  const burstAt = (x: number, y: number, gentle: boolean) => {
    if (!burstLayer?.isConnected) {
      burstLayer = document.createElement('div');
      burstLayer.id = 'sakura-burst-layer';
      burstLayer.setAttribute('aria-hidden', 'true');
      burstLayer.style.cssText = 'position:fixed;inset:0;z-index:60;overflow:hidden;pointer-events:none;';
      document.documentElement.append(burstLayer);
    }
    const count = gentle ? AMBIENT_BURST_COUNT : BUTTON_BURST_COUNT;
    for (let i = 0; i < count; i++) {
      const depth = rand(0.35, 1);
      const size = (gentle ? 6.2 : 7) + depth * (gentle ? 4.4 : 5.5);
      const [tip, base] = PETAL_PALETTE[i % PETAL_PALETTE.length];
      const petal = document.createElement('span');
      petal.style.cssText = [
        'position:absolute',
        'top:0',
        'left:0',
        `width:${size.toFixed(1)}px`,
        `height:${(size * 1.2).toFixed(1)}px`,
        `margin:${(-size * 0.6).toFixed(1)}px 0 0 ${(-size / 2).toFixed(1)}px`,
        `background:linear-gradient(${tip}, ${base} 70%)`,
        `mask:${PETAL_MASK_URL} center / contain no-repeat`,
        `-webkit-mask:${PETAL_MASK_URL} center / contain no-repeat`,
        'will-change:transform,opacity',
      ].join(';');
      burstLayer.append(petal);

      const { keyframes, duration } = sampleFlight(x, y, depth, gentle);
      const flight = petal.animate(keyframes, { duration, delay: rand(0, 40), fill: 'backwards' });
      flights.add(flight);
      flight.finished
        .catch(() => {})
        .finally(() => {
          petal.remove();
          flights.delete(flight);
        });
    }
  };

  const onResize = () => {
    if (resizeRaf !== null) return;
    resizeRaf = requestAnimationFrame(() => {
      resizeRaf = null;
      if (!stopped) resize();
    });
  };

  const onVisibility = () => {
    if (document.hidden || paused) {
      cancelLoop();
      clearBursts();
    } else {
      startLoop();
    }
  };

  const onPointerMove = (event: PointerEvent) => {
    if (paused || event.pointerType !== 'mouse' || document.hidden) return;
    const now = performance.now();
    let vx = 0;
    let vy = 0;
    if (lastPTime !== 0) {
      const dt = Math.max(16, now - lastPTime) / 1000;
      vx = (event.clientX - lastPx) / dt;
      vy = (event.clientY - lastPy) / dt;
    }
    lastPx = event.clientX;
    lastPy = event.clientY;
    lastPTime = now;
    pendingBrush = { x: event.clientX, y: event.clientY, vx, vy };
    if (pointerRaf === null) {
      pointerRaf = requestAnimationFrame(() => {
        pointerRaf = null;
        if (!pendingBrush || stopped) return;
        pointer.x = pendingBrush.x;
        pointer.y = pendingBrush.y;
        pointer.vx = pendingBrush.vx;
        pointer.vy = pendingBrush.vy;
        pointer.time = performance.now();
        pendingBrush = null;
      });
    }
  };

  const onPointerDown = (event: PointerEvent) => {
    if (stopped || paused || document.hidden || event.button !== 0 || !event.isPrimary) return;
    const target = event.target;
    if (!(target instanceof Element)) return;
    if (target.closest(EXCLUDED_SELECTOR)) return;
    const isInteractive = Boolean(target.closest(INTERACTIVE_SELECTOR));
    if (!isInteractive && target.closest('.panel')) return;
    burstAt(event.clientX, event.clientY, !isInteractive);
  };

  resize();
  window.addEventListener('resize', onResize, { passive: true });
  window.addEventListener('pointermove', onPointerMove, { passive: true });
  document.addEventListener('pointerdown', onPointerDown, { passive: true });
  document.addEventListener('visibilitychange', onVisibility);

  requestAnimationFrame(() => {
    if (!stopped && canvas.isConnected) canvas.style.opacity = '1';
  });

  if (!document.hidden) startLoop();

  return {
    setPaused(nextPaused: boolean) {
      if (stopped || paused === nextPaused) return;
      paused = nextPaused;
      if (paused) {
        canvas.style.opacity = '0';
        cancelLoop();
        clearBursts();
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, canvas.width, canvas.height);
      } else {
        canvas.style.opacity = '1';
        if (!document.hidden) startLoop();
      }
    },
    stop() {
      if (stopped) return;
      stopped = true;
      cancelLoop();
      if (resizeRaf !== null) cancelAnimationFrame(resizeRaf);
      if (pointerRaf !== null) cancelAnimationFrame(pointerRaf);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('pointermove', onPointerMove);
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('visibilitychange', onVisibility);
      clearBursts();
      burstLayer?.remove();
      burstLayer = null;
      petals = [];
      sprites = [];
      canvas.remove();
    },
  };
}
