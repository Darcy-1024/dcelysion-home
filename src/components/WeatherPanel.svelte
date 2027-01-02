<script lang="ts">
  import Icon from './Icon.svelte';
  import { formatUpdatedAt, formatWindPower, weatherIcon, type Weather } from '../lib/weather';

  let {
    weather,
    weatherSavedAt,
    weatherBusy,
    weatherError,
    selectedCity,
    greetingTime,
    onLoadWeather,
  }: {
    weather: Weather | null;
    weatherSavedAt: number | undefined;
    weatherBusy: boolean;
    weatherError: string;
    selectedCity: string;
    greetingTime: string;
    onLoadWeather: (city: string, force?: boolean) => void;
  } = $props();

  let cityInput = $state('');
  $effect(() => {
    cityInput = selectedCity;
  });
</script>

<div class="weather-overview" aria-live="polite">
  {#if weather}
    <div class="weather-location">
      <Icon name="pin" size={15} />
      <span>{weather.city}</span>
      {#if greetingTime}
        <span class="weather-time" title="设备时间">· {greetingTime}</span>
      {/if}
      {#if selectedCity}
        <small>手动选择</small>
      {/if}
    </div>
    <div class="temperature-row">
      <div class="weather-current">
        <div class="temperature-line">
          <span class="temperature">{weather.temperature}<sup>°</sup></span>
          <span class="weather-badge">{weather.description}</span>
        </div>
      </div>
      <span class="weather-large-icon" aria-hidden="true">
        <Icon name={weatherIcon(weather.description)} size={54} />
      </span>
    </div>
    <div class="weather-details">
      <div>
        <Icon name="drop" size={17} />
        <span>湿度</span>
        <strong>{weather.humidity}%</strong>
      </div>
      <div>
        <Icon name="wind" size={17} />
        <span>{weather.windDirection}</span>
        <strong>{formatWindPower(weather.windPower)}</strong>
      </div>
    </div>
    <p class="updated-at">{formatUpdatedAt(weather.updatedAt, weatherSavedAt)}</p>
  {:else}
    <div class="weather-empty">
      <Icon name="weather-sun" size={44} />
      <p>{weatherBusy ? '正在看看窗外的天气…' : '暂时没有天气数据'}</p>
    </div>
  {/if}
</div>

{#if weatherError}
  <div class="notice" role="status">
    {weatherError}
    <button type="button" onclick={() => onLoadWeather(selectedCity, true)} disabled={weatherBusy} aria-busy={weatherBusy}>重试</button>
  </div>
{/if}

<form
  class="city-form"
  onsubmit={(event) => {
    event.preventDefault();
    if (cityInput.trim()) onLoadWeather(cityInput.trim());
  }}
>
  <label class="sr-only" for="weather-city">切换城市</label>
  <div class="city-input-row">
    <input id="weather-city" bind:value={cityInput} placeholder="切换城市，如：广州" maxlength="60" autocomplete="off" required />
    <button class="city-submit" type="submit" disabled={weatherBusy} aria-busy={weatherBusy}>查询</button>
  </div>
</form>

<div class="weather-panel-footer">
  <button class="text-button" type="button" onclick={() => onLoadWeather('', true)} disabled={weatherBusy} aria-busy={weatherBusy}>
    <Icon name="pin" size={14} />自动定位
  </button>
  <a href="https://uapis.cn" target="_blank" rel="noopener noreferrer">UAPI</a>
</div>
