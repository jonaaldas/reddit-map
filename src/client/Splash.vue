<script setup lang="ts">
import { context, requestExpandedMode, showToast } from '@devvit/web/client';

const subreddit = context.subredditName ? `r/${context.subredditName}` : 'Your community';

function exploreMap(event: MouseEvent) {
  try {
    // Devvit requires the original, trusted click, before any asynchronous work.
    requestExpandedMode(event, 'game');
  } catch (error) {
    console.error('Failed to open map', error);
    showToast('Could not open the map. Please try again.');
  }
}
</script>

<template>
  <main class="rm-splash">
    <header class="rm-nav">
      <span class="rm-logo">Maps of Places</span>
      <span class="rm-sub">{{ subreddit }}</span>
    </header>

    <!-- Decorative preview only: no map library, network requests or gesture handlers inline. -->
    <svg
      class="rm-preview"
      viewBox="0 0 640 360"
      preserveAspectRatio="xMidYMid slice"
      aria-hidden="true"
      focusable="false"
    >
      <rect
        width="640"
        height="360"
        fill="#edf2e7"
      />
      <path
        d="M420 0 380 110 470 210 430 360H640V0Z"
        fill="#aad3df"
      />
      <path
        d="M50 30h100v65H50zM250 210h95v110h-95z"
        fill="#c7dfbd"
      />
      <g
        fill="none"
        stroke="#fff"
        stroke-width="14"
      >
        <path d="M-20 120 330 120 460 0M0 270 250 270 435 80" />
        <path d="M110 0V360M240 0V360M0 200H420" />
      </g>
      <path
        d="M0 330 320 20"
        fill="none"
        stroke="#f5dca3"
        stroke-width="10"
      />
      <g
        fill="#ff4500"
        stroke="#fff"
        stroke-width="3"
      >
        <path d="M170 85c-22 0-32 27-16 43l16 18 16-18c16-16 6-43-16-43Z" />
        <path d="M350 165c-22 0-32 27-16 43l16 18 16-18c16-16 6-43-16-43Z" />
        <path d="M65 250c-22 0-32 27-16 43l16 18 16-18c16-16 6-43-16-43Z" />
      </g>
      <g fill="#fff">
        <circle
          cx="170"
          cy="110"
          r="7"
        />
        <circle
          cx="350"
          cy="190"
          r="7"
        />
        <circle
          cx="65"
          cy="275"
          r="7"
        />
      </g>
    </svg>

    <section class="rm-intro">
      <h1>Your community, mapped</h1>
      <p>Discover places mentioned in your community.</p>
      <button
        type="button"
        class="rm-explore"
        @click="exploreMap"
      >
        Explore map
      </button>
      <p class="rm-hint">
        Open to pan, zoom and explore pins.
      </p>
    </section>
  </main>
</template>

<style scoped>
.rm-splash {
  position: relative;
  display: flex;
  flex-direction: column;
  justify-content: flex-end;
  width: 100%;
  height: 100%;
  overflow: hidden;
  background: #edf2e7;
  color: #1c1c1c;
  font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
}

.rm-nav {
  position: absolute;
  inset: 0 0 auto;
  z-index: 1;
  display: flex;
  align-items: center;
  gap: 12px;
  justify-content: space-between;
  height: 44px;
  padding: 0 14px;
  background: rgba(255, 255, 255, 0.97);
  border-bottom: 1px solid #edeff1;
}

.rm-logo { flex-shrink: 0; font-size: 15px; font-weight: 900; }
.rm-sub { overflow: hidden; color: #687076; font-size: 12px; text-overflow: ellipsis; white-space: nowrap; }

.rm-preview {
  position: absolute;
  inset: 44px 0 0;
  width: 100%;
  height: calc(100% - 44px);
  pointer-events: none;
}

.rm-intro {
  position: relative;
  margin-top: 44px;
  padding: 24px 16px 20px;
  background: linear-gradient(transparent, rgba(255, 255, 255, 0.97) 32%);
  text-align: center;
}

h1 { margin: 0; font-size: clamp(20px, 5vw, 26px); font-weight: 800; }
p { margin: 6px 0 0; font-size: 13px; }
.rm-hint { color: #596269; font-size: 12px; }

.rm-explore {
  min-height: 44px;
  margin-top: 16px;
  padding: 10px 28px;
  border: none;
  border-radius: 24px;
  background: #d93900;
  color: white;
  font-size: 15px;
  font-weight: 700;
  cursor: pointer;
}

.rm-explore:hover { background: #b83200; }
.rm-explore:focus-visible { outline: 3px solid #1c1c1c; outline-offset: 3px; }

@media (max-height: 260px) {
  .rm-intro { padding: 12px; }
  .rm-explore { margin-top: 10px; }
  .rm-hint { display: none; }
}
</style>
