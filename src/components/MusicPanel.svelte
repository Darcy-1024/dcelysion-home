<script lang="ts">
  import { slide } from 'svelte/transition';
  import { cubicOut } from 'svelte/easing';
  import AlbumCover from './AlbumCover.svelte';
  import Icon from './Icon.svelte';
  import type { MusicPlayer, MusicState, Track } from '../lib/music';

  let {
    tracks,
    player,
    music,
    musicLoading,
    musicError,
    playlistUrl,
    reducedMotion = false,
    showPlaylist = $bindable(false),
    onEnsurePlayer,
  }: {
    tracks: Track[];
    player: MusicPlayer | undefined;
    music: MusicState | null;
    musicLoading: boolean;
    musicError: string;
    playlistUrl: string;
    reducedMotion?: boolean;
    showPlaylist: boolean;
    onEnsurePlayer: () => void;
  } = $props();

  let seeking = $state(false);
  let seekPreview = $state(0);

  const track = $derived(music?.track ?? tracks[0]);
  const modeLabel = $derived(music?.mode === 'one' ? '单曲循环' : music?.mode === 'random' ? '随机播放' : '列表循环');
  const duration = $derived(music?.duration ?? 0);
  const displayedTime = $derived(seeking ? seekPreview : (music?.currentTime ?? 0));
  const progressPercent = $derived(duration > 0 ? Math.max(0, Math.min(100, (displayedTime / duration) * 100)) : 0);
  const volumePercent = $derived(Math.max(0, Math.min(100, (music?.volume ?? 0.7) * 100)));

  $effect(() => {
    const _trackId = track?.id;
    seeking = false;
  });

  function formatTime(seconds: number) {
    if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
    return `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;
  }

  function handleSeekInput(event: Event & { currentTarget: HTMLInputElement }) {
    seeking = true;
    seekPreview = Number(event.currentTarget.value);
  }

  function handleSeekCommit(event: Event & { currentTarget: HTMLInputElement }) {
    const targetTime = Number(event.currentTarget.value);
    seeking = false;
    player?.seek(targetTime);
  }
</script>

<div class="now-playing">
  {#key track?.cover}
    <AlbumCover src={track?.cover} alt={track ? `${track.name} 封面` : '专辑封面'} playing={Boolean(music?.playing)} />
  {/key}
  <div class="track-meta">
    <h3>{track?.name ?? '暂无歌曲'}</h3>
    <p>{track?.artist}</p>
  </div>
</div>

{#if musicLoading}
  <div class="notice" role="status">播放器加载中</div>
{/if}
{#if musicError}
  <div class="notice" role="status">
    {musicError}
    <button type="button" onclick={onEnsurePlayer}>重试</button>
  </div>
{/if}
{#if music?.error}
  <div class="notice" role="status">
    {music.error}
    <button type="button" onclick={() => player?.retry()}>重试</button>
  </div>
{/if}

<div class="progress-control">
  <label class="sr-only" for="music-progress">播放进度</label>
  <input
    id="music-progress"
    type="range"
    min="0"
    max={duration || 1}
    step="0.1"
    value={displayedTime}
    disabled={!duration}
    style={`--range-progress: ${progressPercent}%`}
    oninput={handleSeekInput}
    onchange={handleSeekCommit}
  />
  <div class="time-labels">
    <span>{formatTime(displayedTime)}</span>
    <span>{formatTime(duration)}</span>
  </div>
</div>

<div class="playback-controls">
  <button
    class="icon-button mode-button"
    type="button"
    disabled={!player}
    aria-busy={musicLoading}
    onclick={() => player?.cycleMode()}
    aria-label={`播放模式：${modeLabel}，点击切换`}
    title={modeLabel}
  >
    <Icon name={music?.mode === 'random' ? 'shuffle' : 'repeat'} size={19} />
    {#if music?.mode === 'one'}<span class="single-badge">1</span>{/if}
  </button>
  <button class="icon-button" type="button" disabled={!player} aria-busy={musicLoading} onclick={() => player?.previous()} aria-label="上一首">
    <Icon name="previous" size={22} />
  </button>
  <button
    class="play-button"
    type="button"
    disabled={!player}
    aria-busy={musicLoading || music?.loading}
    onclick={() => player?.toggle()}
    aria-label={music?.playing ? '暂停' : '播放'}
  >
    <Icon name={music?.playing ? 'pause' : 'play'} size={27} />
  </button>
  <button class="icon-button" type="button" disabled={!player} aria-busy={musicLoading} onclick={() => player?.next()} aria-label="下一首">
    <Icon name="next" size={22} />
  </button>
  <button
    class="icon-button"
    type="button"
    class:active-control={showPlaylist}
    onclick={() => { showPlaylist = !showPlaylist; }}
    aria-label="歌单"
    aria-expanded={showPlaylist}
    aria-controls="playlist"
  >
    <Icon name="list" size={20} />
  </button>
</div>

<div class="volume-control">
  <Icon name="volume" size={16} />
  <label class="sr-only" for="music-volume">音量</label>
  <input
    id="music-volume"
    disabled={!player}
    type="range"
    min="0"
    max="1"
    step="0.01"
    value={music?.volume ?? 0.7}
    style={`--range-progress: ${volumePercent}%`}
    oninput={(event) => player?.setVolume(Number(event.currentTarget.value))}
  />
  <span>{Math.round(volumePercent)}%</span>
</div>

{#if showPlaylist}
  <div class="playlist" id="playlist" transition:slide={{ duration: reducedMotion ? 0 : 280, easing: cubicOut }}>
    <div class="playlist-scroll">
      {#each tracks as item, index}
        <button
          class="playlist-track"
          type="button"
          class:selected={music?.index === index}
          disabled={!player}
          aria-busy={musicLoading}
          onclick={() => player?.select(index)}
          aria-label={`播放 ${item.name}`}
          aria-current={music?.index === index ? 'true' : undefined}
        >
          <span class="track-number">{String(index + 1).padStart(2, '0')}</span>
          <span>
            <strong>{item.name}</strong>
            <small>{item.artist}</small>
          </span>
          {#if music?.index === index}<Icon name="music" size={15} />{/if}
        </button>
      {/each}
    </div>
  </div>
{/if}

<div class="music-panel-footer">
  <a
    class="music-playlist-link"
    href={playlistUrl}
    target="_blank"
    rel="noopener noreferrer"
    aria-label="前往博客查看我的歌单（新标签页）"
  >
    <span>更多歌单</span>
    <Icon name="arrow" size={13} />
  </a>
</div>
