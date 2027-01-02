<script lang="ts">
  import Icon from './Icon.svelte';

  let { src, alt, playing = false }: { src?: string; alt: string; playing?: boolean } = $props();
  let failed = $state(false);
  let loaded = $state(false);
</script>

<!-- §8.4: preserve the cover footprint when its image is unavailable. -->
<div class="album-cover-stage" class:is-playing={playing} class:is-fallback={!src || failed}>
  {#if src && !failed && loaded}
    <img class="album-cover-glow" {src} alt="" aria-hidden="true" decoding="async" />
  {:else}
    <span class="album-cover-glow album-cover-glow-fallback" aria-hidden="true"></span>
  {/if}
  {#if !src || failed}
    <div class="album-cover cover-fallback" role="img" aria-label={`${alt}（暂无封面）`}>
      <Icon name="music" size={28} />
      <span>暂无封面</span>
    </div>
  {:else}
    <img
      class="album-cover"
      {src}
      {alt}
      width="100"
      height="100"
      onload={() => { loaded = true; }}
      onerror={() => { failed = true; loaded = false; }}
    />
  {/if}
</div>
