<script lang="ts">
  import { onMount, tick } from 'svelte';
  import { fade, fly } from 'svelte/transition';
  import Icon from './Icon.svelte';
  import WeatherPanel from './WeatherPanel.svelte';
  import MusicPanel from './MusicPanel.svelte';
  import type { HomeData, IconData, Social } from '../lib/home';
  import {
    CACHE_TTL,
    fetchWeather,
    readWeatherCache,
    writeWeatherCache,
    readSelectedCity,
    saveSelectedCity,
    weatherIcon,
    type Weather,
  } from '../lib/weather';
  import type { MusicPlayer, MusicState } from '../lib/music';
  import type { SakuraHandle } from '../lib/sakura';
  import { afterLoadIdle, backgroundAllowed, WallpaperCandidate, attachVideo } from '../lib/media';
  import { GreetingClock, type Greeting } from '../lib/greeting';
  import { splitBio } from '../lib/text';
  import {
    getBlogRouter,
    resolveBlogHref,
    usesManagedBlogRoute,
    type BlogRouter,
    type BlogRouteState,
  } from '../lib/blog-route';

  let { data, icons }: { data: HomeData; icons: Record<string, IconData> } = $props();
  let blogRouter: BlogRouter | undefined;
  let blogRoute = $state<BlogRouteState | undefined>();
  const managedBlogRoute = $derived(usesManagedBlogRoute(data.blogUrl));
  const blogUrl = $derived(resolveBlogHref(data.blogUrl, blogRoute?.source ?? 'edgeone'));
  const playlistUrl = $derived(resolveBlogHref(data.blogUrl, blogRoute?.source ?? 'edgeone', '/music/'));
  const blogChoice = $derived(blogRoute?.mode === 'manual' ? blogRoute.source : 'auto');

  let activePanel = $state<'weather' | 'music' | null>(null);
  let homeElement = $state<HTMLElement>();
  let panelElement = $state<HTMLElement>();
  let returnFocus: HTMLElement | null = null;
  let reducedMotion = $state(false);
  let typedBio = $state(data.profile.bio);
  let bioRevealed = $state(true);
  let immersive = $state(false);
  let sakuraHandle = $state<SakuraHandle | undefined>();
  let currentWallpaper = $state(data.defaultWallpaper.desktop.poster);
  let defaultWallpaperActive = $state(true);
  let mobileWallpaper = $state(false);
  let mounted = $state(false);
  let showCnBeian = $state(true);
  let videoFailed = $state(false);
  let videoPlaying = $state(false);
  let videoReady = $state(false);
  let saveData = $state(false);
  let pageVisible = $state(true);
  let videoStarted = $state(false);
  let blogProbeDeadline = $state(false);
  let videoController: ReturnType<typeof attachVideo> | undefined;
  const wallpaperCandidate = new WallpaperCandidate();
  let cancelMusicIdle = () => {};
  let unsubscribeMusic = () => {};
  let musicPromise: Promise<void> | undefined;
  let musicLoading = $state(false);
  let musicError = $state('');
  const defaultWallpaper = $derived(mobileWallpaper ? data.defaultWallpaper.mobile : data.defaultWallpaper.desktop);
  let previousWallpaper = $state('');
  let wallpaperBusy = $state(false);
  let wallpaperNotice = $state('');
  let socialNotice = $state('');
  let socialNoticeTimer: ReturnType<typeof setTimeout> | undefined;
  let wallpaperList = data.wallpapers.desktop;
  let alive = false;
  let wallpaperVersion = 0;
  let weather = $state<Weather | null>(null);
  let weatherSavedAt = $state<number>();
  let weatherBusy = $state(false);
  let weatherError = $state('');
  let selectedCity = $state('');
  let weatherController: AbortController | undefined;
  let weatherVersion = 0;
  let greeting = $state<Greeting>({ text: '你好', time: '', source: 'device' });
  let player = $state<MusicPlayer | undefined>();
  let music = $state<MusicState | null>(null);
  let showPlaylist = $state(false);
  const track = $derived(music?.track ?? data.tracks[0]);
  const weatherMood = $derived(
    weather
      ? weatherIcon(weather.description).replace('weather-', '')
      : undefined,
  );

  const waitingForVideo = $derived(defaultWallpaperActive && !videoFailed && !reducedMotion && !videoPlaying);

  $effect(() => {
    sakuraHandle?.setPaused(immersive);
  });

  // A slow video must not indefinitely block route selection. Music is always available on demand.
  $effect(() => {
    if (!mounted || !pageVisible || saveData) return;
    const waiting = waitingForVideo;
    if (waiting && !blogProbeDeadline) return;
    const cancelProbe = managedBlogRoute ? afterLoadIdle(() => {
      if (alive && backgroundAllowed()) void blogRouter?.probeOnce();
    }) : undefined;
    if (!waiting) scheduleMusic();
    return () => {
      cancelProbe?.();
      cancelMusicIdle();
    };
  });

  function videoAction(node: HTMLVideoElement) {
    videoStarted = true;
    videoPlaying = false;
    videoReady = false;
    const controller = attachVideo(
      node,
      (playing) => {
        videoPlaying = playing;
        if (playing) {
          videoReady = true;
        }
      },
      () => {
        videoFailed = true;
        videoPlaying = false;
        videoReady = false;
      },
      () => alive && pageVisible && !saveData && !reducedMotion && defaultWallpaperActive,
    );
    videoController = controller;
    return {
      destroy() {
        controller.destroy();
        if (videoController === controller) videoController = undefined;
      },
    };
  }

  function ensureMusicPlayer(): Promise<void> {
    if (player) return Promise.resolve();
    if (musicPromise) return musicPromise;
    musicLoading = true;
    musicError = '';
    musicPromise = import('../lib/music')
      .then(({ getMusicPlayer }) => {
        if (!alive) return;
        player = getMusicPlayer(data.tracks);
        player.resumeBackground();
        unsubscribeMusic = player.subscribe((state) => {
          music = state;
        });
      })
      .catch(() => {
        if (alive) musicError = '播放器加载失败，请重试';
        musicPromise = undefined;
      })
      .finally(() => {
        if (alive) musicLoading = false;
      });
    return musicPromise;
  }

  function scheduleMusic() {
    cancelMusicIdle();
    if (!alive || !backgroundAllowed()) return;
    cancelMusicIdle = afterLoadIdle(() => {
      if (!alive || waitingForVideo || !backgroundAllowed()) return;
      void ensureMusicPlayer().then(() => {
        if (alive && !waitingForVideo && backgroundAllowed()) player?.preloadFirstTrack();
      });
    });
  }

  async function openPanel(kind: 'weather' | 'music', event: MouseEvent) {
    returnFocus = event.currentTarget as HTMLElement;
    activePanel = kind;
    if (kind === 'music') {
      cancelMusicIdle();
      void ensureMusicPlayer();
    }
    await tick();
    panelElement?.querySelector<HTMLButtonElement>('button')?.focus();
  }

  function closePanel() {
    activePanel = null;
    void tick().then(() => returnFocus?.focus());
  }

  function toggleImmersive() {
    if (activePanel) return;
    immersive = !immersive;
  }

  function exitImmersive() {
    immersive = false;
  }

  function handleKeydown(event: KeyboardEvent) {
    if (activePanel) {
      if (event.key === 'Escape') {
        event.preventDefault();
        closePanel();
      }
      if (event.key === 'Tab' && panelElement) {
        const focusable = Array.from(
          panelElement.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), a[href], [tabindex="0"]'),
        );
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (!panelElement.contains(document.activeElement)) {
          event.preventDefault();
          (event.shiftKey ? last : first)?.focus();
        } else if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last?.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first?.focus();
        }
      }
      return;
    }
    if (event.key === 'Escape' && immersive) {
      event.preventDefault();
      exitImmersive();
      return;
    }
    if (
      (event.key === 'h' || event.key === 'H') &&
      !event.ctrlKey &&
      !event.metaKey &&
      !event.altKey &&
      !event.isComposing
    ) {
      const target = event.target as HTMLElement | null;
      const tag = target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable) return;
      event.preventDefault();
      toggleImmersive();
    }
  }

  async function changeWallpaper() {
    if (wallpaperBusy || !wallpaperList.length) return;
    const candidate = wallpaperCandidate.take(wallpaperList, currentWallpaper);
    if (!candidate) return;
    const version = ++wallpaperVersion;
    wallpaperBusy = true;
    wallpaperNotice = '';
    try {
      await candidate.ready;
      if (!alive || version !== wallpaperVersion) return;
      previousWallpaper = currentWallpaper;
      currentWallpaper = candidate.url;
      defaultWallpaperActive = false;
      wallpaperCandidate.clear();
    } catch {
      if (alive && version === wallpaperVersion) wallpaperNotice = '这张壁纸暂时加载不了，再试一次吧';
    } finally {
      if (alive && version === wallpaperVersion) wallpaperBusy = false;
    }
  }

  function restoreDefaultWallpaper() {
    if (defaultWallpaperActive) return;
    wallpaperVersion++;
    wallpaperBusy = false;
    wallpaperNotice = '';
    previousWallpaper = currentWallpaper;
    currentWallpaper = defaultWallpaper.poster;
    defaultWallpaperActive = true;
    videoFailed = false;
    wallpaperCandidate.clear();
  }

  async function loadWeather(city: string, force = false) {
    const version = ++weatherVersion;
    weatherController?.abort();
    weatherController = new AbortController();
    selectedCity = city;
    saveSelectedCity(city);
    weatherError = '';
    const cached = readWeatherCache(city || undefined);
    weather = cached?.data ?? null;
    weatherSavedAt = cached?.savedAt;
    if (!force && cached && Date.now() - cached.savedAt < CACHE_TTL) {
      weatherBusy = false;
      return;
    }
    weatherBusy = true;
    try {
      const result = await fetchWeather(city || undefined, weatherController.signal);
      if (!alive || version !== weatherVersion) return;
      weather = result;
      weatherSavedAt = undefined;
      writeWeatherCache(city || undefined, result);
    } catch (error) {
      if (!alive || version !== weatherVersion) return;
      weatherError = `${error instanceof Error ? error.message : '天气暂时不可用'}${weather ? ' · 当前显示上次数据' : ''}`;
    } finally {
      if (alive && version === weatherVersion) weatherBusy = false;
    }
  }

  function socialLabel(social: Social) {
    if (social.label) return social.label;
    return social.encodedEmail ? '发送邮件' : `${social.name}（新标签页）`;
  }

  function socialTitle(social: Social) {
    if (social.title) return social.title;
    return social.encodedEmail ? '邮箱' : social.name;
  }

  function emailClick(event: MouseEvent, social: Social) {
    if (!social.encodedEmail) return;
    event.preventDefault();
    const address = atob(social.encodedEmail);
    if (navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(address).then(
        () => {
          if (!alive) return;
          clearTimeout(socialNoticeTimer);
          socialNotice = '已复制邮箱地址';
          socialNoticeTimer = setTimeout(() => {
            if (alive) socialNotice = '';
          }, 3200);
        },
        () => {},
      );
    }
    window.location.href = `mailto:${address}`;
  }

  onMount(() => {
    alive = true;
    showCnBeian = !/(^|\.)elysion\.moe$/i.test(window.location.hostname);
    blogRouter = getBlogRouter();
    const unsubscribeBlog = blogRouter.mount((state) => {
      blogRoute = state;
    }, { autoProbe: false });
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const mobile = window.matchMedia('(max-width: 640px)');
    const finePointer = window.matchMedia('(hover: hover) and (pointer: fine)');
    reducedMotion = motion.matches;
    let typeTimer: ReturnType<typeof setTimeout> | undefined;
    const letters = splitBio(data.profile.bio);
    // One-time poetic reveal; replays cleanly when prefers-reduced-motion toggles off.
    const startTyping = () => {
      clearTimeout(typeTimer);
      if (reducedMotion || !letters.length) {
        typedBio = data.profile.bio;
        bioRevealed = true;
        return;
      }
      let index = 0;
      typedBio = '';
      bioRevealed = false;
      const step = () => {
        index += 1;
        typedBio = letters.slice(0, index).join('');
        if (index >= letters.length) {
          bioRevealed = true;
          return;
        }
        const ch = letters[index - 1];
        const delay = /[，。、,.]/.test(ch) ? 260 : 95;
        typeTimer = setTimeout(step, delay);
      };
      typeTimer = setTimeout(step, 320);
    };
    startTyping();
    let parallaxFrame = 0;
    let targetPx = 0;
    let targetPy = 0;
    const resetParallax = () => {
      if (parallaxFrame) {
        cancelAnimationFrame(parallaxFrame);
        parallaxFrame = 0;
      }
      targetPx = 0;
      targetPy = 0;
      homeElement?.style.setProperty('--parallax-x', '0');
      homeElement?.style.setProperty('--parallax-y', '0');
    };
    const applyParallax = () => {
      parallaxFrame = 0;
      if (!homeElement || reducedMotion || !finePointer.matches) return;
      homeElement.style.setProperty('--parallax-x', targetPx.toFixed(4));
      homeElement.style.setProperty('--parallax-y', targetPy.toFixed(4));
    };
    const onPointerMove = (event: PointerEvent) => {
      if (reducedMotion || !finePointer.matches || event.pointerType !== 'mouse') return;
      const nx = Math.max(-1, Math.min(1, (event.clientX / Math.max(1, window.innerWidth) - 0.5) * 2));
      const ny = Math.max(-1, Math.min(1, (event.clientY / Math.max(1, window.innerHeight) - 0.5) * 2));
      targetPx = nx;
      targetPy = ny;
      if (!parallaxFrame) parallaxFrame = requestAnimationFrame(applyParallax);
    };
    const onPointerLeave = () => {
      targetPx = 0;
      targetPy = 0;
      if (!parallaxFrame) parallaxFrame = requestAnimationFrame(applyParallax);
    };
    let sakuraVersion = 0;
    const syncSakura = () => {
      const version = ++sakuraVersion;
      if (reducedMotion) {
        sakuraHandle?.stop();
        sakuraHandle = undefined;
        return;
      }
      if (sakuraHandle) return;
      void import('../lib/sakura').then(({ startSakura }) => {
        if (!alive || reducedMotion || version !== sakuraVersion || sakuraHandle) return;
        sakuraHandle = startSakura();
        if (immersive) sakuraHandle.setPaused(true);
      });
    };
    syncSakura();
    const onMotion = () => {
      reducedMotion = motion.matches;
      if (reducedMotion) resetParallax();
      if (!pageVisible) videoStarted = false;
      syncSakura();
      startTyping();
    };
    const setWallpapers = () => {
      mobileWallpaper = mobile.matches;
      wallpaperList = mobile.matches ? data.wallpapers.mobile : data.wallpapers.desktop;
      wallpaperVersion++;
      wallpaperCandidate.clear();
      videoPlaying = false;
      videoReady = false;
      if (!pageVisible) videoStarted = false;
      wallpaperBusy = false;
      if (defaultWallpaperActive) {
        currentWallpaper = mobile.matches ? data.defaultWallpaper.mobile.poster : data.defaultWallpaper.desktop.poster;
        previousWallpaper = '';
        videoFailed = false;
      }
    };
    motion.addEventListener('change', onMotion);
    mobile.addEventListener('change', setWallpapers);
    setWallpapers();
    const greetingClock = new GreetingClock((value) => {
      greeting = value;
    });
    greetingClock.start();
    const connection = (navigator as Navigator & { connection?: EventTarget & { saveData?: boolean } }).connection;
    const onConnection = () => {
      saveData = connection?.saveData === true;
      if (!pageVisible) videoStarted = false;
    };
    saveData = connection?.saveData === true;
    pageVisible = document.visibilityState === 'visible';
    connection?.addEventListener('change', onConnection);
    mounted = true;
    void tick().then(() => {
      if (alive && weatherVersion === 0) void loadWeather(readSelectedCity());
    });
    const blogSettleTimer = setTimeout(() => {
      blogProbeDeadline = true;
    }, 1200);
    const onVisible = () => {
      pageVisible = document.visibilityState === 'visible';
      if (pageVisible) {
        videoController?.resume();
        void loadWeather(selectedCity);
        greetingClock.resume();
      } else {
        videoController?.pause();
        cancelMusicIdle();
      }
    };
    let scrollFrame = 0;
    const syncScrollProgress = () => {
      scrollFrame = 0;
      if (!homeElement) return;
      const maxScroll = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
      const progress = maxScroll > 0 ? Math.min(1, Math.max(0, window.scrollY / maxScroll)) : 0;
      homeElement.style.setProperty('--scroll-progress', progress.toFixed(4));
    };
    const onScroll = () => {
      if (scrollFrame) return;
      scrollFrame = requestAnimationFrame(syncScrollProgress);
    };
    syncScrollProgress();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll, { passive: true });
    window.addEventListener('pointermove', onPointerMove, { passive: true });
    document.addEventListener('pointerleave', onPointerLeave);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      alive = false;
      unsubscribeBlog();
      wallpaperVersion++;
      weatherVersion++;
      weatherController?.abort();
      greetingClock.stop();
      clearTimeout(typeTimer);
      clearTimeout(blogSettleTimer);
      clearTimeout(socialNoticeTimer);
      cancelAnimationFrame(scrollFrame);
      cancelAnimationFrame(parallaxFrame);
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
      window.removeEventListener('pointermove', onPointerMove);
      document.removeEventListener('pointerleave', onPointerLeave);
      unsubscribeMusic();
      sakuraVersion++;
      sakuraHandle?.stop();
      sakuraHandle = undefined;
      player?.suspendBackground();
      cancelMusicIdle();
      wallpaperCandidate.clear();
      connection?.removeEventListener('change', onConnection);
      motion.removeEventListener('change', onMotion);
      mobile.removeEventListener('change', setWallpapers);
      document.removeEventListener('visibilitychange', onVisible);
    };
  });
</script>

<svelte:window onkeydown={handleKeydown} />

<div
  class="home"
  class:is-custom-wallpaper={!defaultWallpaperActive}
  class:is-immersive={immersive}
  bind:this={homeElement}
  style={`--accent-hue: ${data.accentHue}`}
>
  <svg class="optical-filters" width="0" height="0" aria-hidden="true" focusable="false">
    <defs>
      <filter
        id="blog-glass-refract"
        x="-12%"
        y="-24%"
        width="124%"
        height="148%"
        color-interpolation-filters="sRGB"
      >
        <feImage
          preserveAspectRatio="none"
          result="xMap"
          href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 200 50'%3E%3Cdefs%3E%3ClinearGradient id='x' x1='0%25' y1='0%25' x2='100%25' y2='0%25'%3E%3Cstop offset='0%25' stop-color='rgb(255,0,0)'/%3E%3Cstop offset='10%25' stop-color='rgb(172,0,0)'/%3E%3Cstop offset='21%25' stop-color='rgb(128,0,0)'/%3E%3Cstop offset='79%25' stop-color='rgb(128,0,0)'/%3E%3Cstop offset='90%25' stop-color='rgb(84,0,0)'/%3E%3Cstop offset='100%25' stop-color='rgb(0,0,0)'/%3E%3C/linearGradient%3E%3C/defs%3E%3Crect width='200' height='50' fill='url(%23x)'/%3E%3C/svg%3E"
        />
        <feImage
          preserveAspectRatio="none"
          result="yMap"
          href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 200 50'%3E%3Cdefs%3E%3ClinearGradient id='y' x1='0%25' y1='0%25' x2='0%25' y2='100%25'%3E%3Cstop offset='0%25' stop-color='rgb(0,255,0)'/%3E%3Cstop offset='20%25' stop-color='rgb(0,164,0)'/%3E%3Cstop offset='35%25' stop-color='rgb(0,128,0)'/%3E%3Cstop offset='65%25' stop-color='rgb(0,128,0)'/%3E%3Cstop offset='80%25' stop-color='rgb(0,92,0)'/%3E%3Cstop offset='100%25' stop-color='rgb(0,0,0)'/%3E%3C/linearGradient%3E%3C/defs%3E%3Crect width='200' height='50' fill='url(%23y)'/%3E%3C/svg%3E"
        />
        <feComposite in="xMap" in2="yMap" operator="arithmetic" k1="0" k2="1" k3="1" k4="0" result="lensMap" />
        <feGaussianBlur in="SourceGraphic" stdDeviation="0.4" result="softSource" />
        <feDisplacementMap in="softSource" in2="lensMap" scale="11" xChannelSelector="R" yChannelSelector="G" />
      </filter>
    </defs>
  </svg>
  <div class="wallpaper" aria-hidden="true">
    {#if previousWallpaper}<img class="wallpaper-image" src={previousWallpaper} alt="" />{/if}
    {#if defaultWallpaperActive}
      <picture>
        <source media="(max-width: 640px)" srcset={data.defaultWallpaper.mobile.poster} />
        <img class="wallpaper-image" src={data.defaultWallpaper.desktop.poster} alt="" fetchpriority="high"
          in:fade={{ duration: reducedMotion || !previousWallpaper ? 0 : 650 }}
          onintroend={() => { previousWallpaper = ''; }} />
      </picture>
    {:else}
      {#key currentWallpaper}
        <img class="wallpaper-image" src={currentWallpaper} alt="" in:fade|global={{ duration: reducedMotion ? 0 : 650 }}
          onintroend={() => { previousWallpaper = ''; }} />
      {/key}
    {/if}
    {#if mounted && defaultWallpaperActive && !reducedMotion && !saveData && !videoFailed && (pageVisible || videoStarted)}
      {#key defaultWallpaper.video}
        <video
          use:videoAction
          class="wallpaper-image wallpaper-video"
          class:video-ready={videoReady}
          class:mobile-video={mobileWallpaper}
          src={defaultWallpaper.video}
          muted
          loop
          playsinline
          preload="auto"
        ></video>
      {/key}
    {/if}
    <div class="wallpaper-shade"></div>
  </div>

  <div class="home-surface" inert={activePanel !== null || immersive}>
    <header class="topbar">
      <a
        class="wordmark"
        class:is-custom-wallpaper={!defaultWallpaperActive}
        href={blogUrl}
        target="_blank"
        rel="noopener noreferrer"
        aria-label="DcElysion 博客（新标签页）"
      >
        <img src={data.logo} alt="DcElysion" width="192" height="55" fetchpriority="high" />
      </a>
      <button
        class="weather-trigger glass"
        type="button"
        data-weather-mood={weatherMood}
        onclick={(event) => openPanel('weather', event)}
        aria-haspopup="dialog"
        aria-expanded={activePanel === 'weather'}
        aria-controls="home-panel"
      >
        <span class="weather-trigger-icon" aria-hidden="true">
          <Icon name={weather ? weatherIcon(weather.description) : 'weather-cloudy'} size={20} />
        </span>
        <span class="weather-trigger-copy">
          <span class="weather-greeting">{greeting.text}</span>
          <span class="weather-trigger-summary">
            {weather ? `${weather.city} · ${weather.temperature}°` : weatherBusy ? '正在获取天气' : '查看天气'}
          </span>
        </span>
        <span class="trigger-chevron" class:open={activePanel === 'weather'}>
          <Icon name="chevron-down" size={14} />
        </span>
      </button>
    </header>

    <main class="identity">
      <div class="identity-heading">
        <div class="avatar-orbit" tabindex="0" role="img" aria-label={`${data.profile.name} 的头像`}>
          <span class="avatar-wave" aria-hidden="true"></span>
          <span class="avatar-wave" aria-hidden="true"></span>
          <span class="avatar-wave" aria-hidden="true"></span>
          <div class="avatar-ring">
            <img class="avatar" src={data.profile.avatar} alt="" width="150" height="150" fetchpriority="high" />
          </div>
          <span class="orbit-dot"></span>
        </div>
        <div class="identity-name">
          <p class="eyebrow">Welcome to DcElysion</p>
          <h1>{data.profile.name}</h1>
        </div>
      </div>

      <p class="bio">
        <span class="sr-only">{data.profile.bio}</span>
        <span aria-hidden="true" class="bio-stage">
          <span class="bio-placeholder">{data.profile.bio}</span>
          <span class="bio-text">{typedBio}<span class:typing={!reducedMotion && !bioRevealed} class:settled={!reducedMotion && bioRevealed} class="typing-caret"></span></span>
        </span>
      </p>

      <div class="identity-divider" aria-hidden="true"><span></span><i></i><span></span></div>

      <div class="identity-actions">
        <!-- BLOG_ENTRY_START：入口与线路控件同步启用，开关位于 lib/blog-route.ts。 -->
        <a class="blog-link glass" href={blogUrl} target="_blank" rel="noopener noreferrer">
          <span class="blog-link-refract" aria-hidden="true"></span>
          <span class="blog-link-caustic" aria-hidden="true"></span>
          <span class="blog-link-label">进入博客</span><Icon name="arrow" size={18} />
        </a>
        <div class="blog-route-controls" role="group" aria-label="博客线路" hidden>
          <button type="button" aria-pressed={blogChoice === 'auto'} onclick={() => blogRouter?.select('auto')}>自动</button>
          <button type="button" aria-pressed={blogChoice === 'cloudflare'} onclick={() => blogRouter?.select('cloudflare')}>Cloudflare</button>
          <button type="button" aria-pressed={blogChoice === 'edgeone'} onclick={() => blogRouter?.select('edgeone')}>EdgeOne</button>
          <button type="button" onclick={() => void blogRouter?.retest()}>重新测速</button>
          <span role="status">
            {blogRoute?.status === 'pending' ? '正在选择线路' : blogRoute?.source === 'cloudflare' ? '当前线路：Cloudflare' : '当前线路：EdgeOne'}
          </span>
        </div>
        <!-- BLOG_ENTRY_END -->

        <div class="socials-group">
          <nav class="socials" aria-label="社交链接">
            {#each data.socials as social}
              <a
                class="social-link glass"
                href={social.url ?? '#email'}
                onclick={(event) => emailClick(event, social)}
                target={social.encodedEmail ? undefined : '_blank'}
                rel={social.encodedEmail ? undefined : 'noopener noreferrer'}
                aria-label={socialLabel(social)}
                title={socialTitle(social)}
              >
                {#if icons[social.icon]}
                  <svg
                    aria-hidden="true"
                    width="20"
                    height="20"
                    viewBox={`0 0 ${icons[social.icon].width} ${icons[social.icon].height}`}
                    fill="currentColor"
                  >
                    {@html icons[social.icon].body}
                  </svg>
                {/if}
              </a>
            {/each}
          </nav>
          {#if socialNotice}
            <p class="social-notice" role="status" transition:fade={{ duration: reducedMotion ? 0 : 140 }}>{socialNotice}</p>
          {/if}
        </div>
      </div>
    </main>

    <footer class="bottom-bar">
      <div class="wallpaper-control">
        <div class="wallpaper-buttons">
          <button
            class="wallpaper-trigger glass"
            type="button"
            onclick={changeWallpaper}
            disabled={wallpaperBusy}
            aria-busy={wallpaperBusy}
            aria-label="随机壁纸"
          >
            <span class:spinning={wallpaperBusy}><Icon name="shuffle" size={18} /></span>
            <span>{wallpaperBusy ? '加载壁纸' : '随机壁纸'}</span>
          </button>
          <button
            class="wallpaper-immerse glass"
            type="button"
            onclick={toggleImmersive}
            aria-label="沉浸赏图（隐藏界面，快捷键 H）"
            title="沉浸赏图（H）"
          >
            <Icon name="eye" size={17} />
            <span>沉浸赏图</span>
          </button>
          {#if !defaultWallpaperActive}
            <button
              class="wallpaper-restore glass"
              type="button"
              onclick={restoreDefaultWallpaper}
              aria-label="恢复默认动态壁纸"
              title="恢复默认动态壁纸"
              transition:fade={{ duration: reducedMotion ? 0 : 150 }}
            >
              <Icon name="restore" size={16} />
              <span>恢复默认</span>
            </button>
          {/if}
        </div>
        <p class="wallpaper-notice" role="status">{wallpaperNotice}</p>
      </div>

      <button
        class="music-trigger glass"
        type="button"
        class:is-playing={music?.playing}
        onclick={(event) => openPanel('music', event)}
        aria-label={music?.playing ? `正在播放：${track?.name}，打开音乐面板` : '听一首歌，打开音乐面板'}
        aria-haspopup="dialog"
        aria-expanded={activePanel === 'music'}
        aria-controls="home-panel"
      >
        <span class="music-trigger-symbol" aria-hidden="true">
          <span class="music-trigger-note"><Icon name="music" size={20} /></span>
          {#if music?.playing}<i></i><i></i><i></i><i></i>{/if}
        </span>
        <span class="music-trigger-copy">
          <span>{music?.playing ? track?.name : '听一首歌'}</span>
          <small>{music?.playing ? track?.artist : '让旋律陪你片刻'}</small>
        </span>
        <span class="trigger-chevron" class:open={activePanel === 'music'}>
          <Icon name="chevron-up" size={15} />
        </span>
      </button>
    </footer>
  </div>

  <div class="icp-footer" inert={activePanel !== null || immersive}>
    <a class="icp-record" href="https://icp.gov.moe/elysion1024.html" target="_blank" rel="noopener noreferrer">萌ICP备Elysion1024</a>
    {#if showCnBeian}
      <a class="icp-record icp-record-cn" href="https://beian.miit.gov.cn/" target="_blank" rel="noopener noreferrer">粤ICP备2026151958号-1</a>
      <a class="icp-record icp-record-cn public-security-record" href="https://beian.mps.gov.cn/#/query/webSearch?code=44011302006031" rel="noopener noreferrer" target="_blank">
        <img src="/assets/public-security-beian.png" width="14" height="16" alt="" />粤公网安备44011302006031号
      </a>
    {/if}
  </div>

  {#if immersive}
    <button
      class="immersive-backdrop"
      type="button"
      onclick={exitImmersive}
      tabindex="-1"
      aria-label="退出沉浸赏图"
      transition:fade={{ duration: reducedMotion ? 0 : 200 }}
    ></button>
    <button
      class="immersive-exit glass"
      type="button"
      onclick={exitImmersive}
      aria-label="退出沉浸赏图（快捷键 H 或 Esc）"
      transition:fade={{ duration: reducedMotion ? 0 : 240 }}
    >
      <Icon name="eye-off" size={15} />
      <span>退出沉浸</span>
      <kbd>H</kbd>
    </button>
  {/if}

  {#if activePanel}
    <button
      class="panel-backdrop"
      type="button"
      onclick={closePanel}
      tabindex="-1"
      aria-label="关闭面板"
      transition:fade={{ duration: reducedMotion ? 0 : 160 }}
    ></button>
    <section
      class="panel glass"
      class:weather-panel={activePanel === 'weather'}
      class:music-panel={activePanel === 'music'}
      data-weather-mood={activePanel === 'weather' ? weatherMood : undefined}
      id="home-panel"
      role="dialog"
      aria-modal="true"
      aria-labelledby="panel-title"
      tabindex="-1"
      bind:this={panelElement}
      transition:fly={{
        y: mobileWallpaper ? 24 : activePanel === 'weather' ? -12 : 12,
        duration: reducedMotion ? 0 : 220,
      }}
    >
      <div class="panel-heading">
        <h2 id="panel-title">{activePanel === 'weather' ? '天气' : '音乐'}</h2>
        <button class="icon-button close-button" type="button" onclick={closePanel} aria-label="关闭面板">
          <Icon name="close" />
        </button>
      </div>

      {#if activePanel === 'weather'}
        <WeatherPanel
          {weather}
          {weatherSavedAt}
          {weatherBusy}
          {weatherError}
          {selectedCity}
          greetingTime={greeting.time}
          onLoadWeather={(city, force) => void loadWeather(city, force)}
        />
      {:else}
        <MusicPanel
          tracks={data.tracks}
          {player}
          {music}
          {musicLoading}
          {musicError}
          {playlistUrl}
          {reducedMotion}
          bind:showPlaylist
          onEnsurePlayer={() => void ensureMusicPlayer()}
        />
      {/if}
    </section>
  {/if}
</div>
