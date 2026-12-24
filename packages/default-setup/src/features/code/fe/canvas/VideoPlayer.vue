<template>
  <media-player
    ref="playerRef"
    class="max-h-full w-full"
    :title="lastNameOf(filePath)"
    :src="source"
    playsinline
    load="eager"
    @can-play="restoreSavedTime"
  >
    <media-provider />
    <!-- Its other layout, for a small player, is made for touch: its menu comes up at the foot of the window -->
    <media-video-layout color-scheme="dark" small-when="never" />
  </media-player>
</template>

<script lang="ts">
/** Where each video was left, by its path: a player goes with its tab, and is another one when the tab is shown again */
const savedTimes = new Map<string, number>();
</script>

<script setup lang="ts">
import 'vidstack/player/styles/default/theme.css';
import 'vidstack/player/styles/default/layouts/video.css';
import 'vidstack/player';
import 'vidstack/player/layouts/default';
import 'vidstack/player/ui';
import { computed, ref, onBeforeUnmount } from 'vue';
import type { MediaPlayerElement } from 'vidstack/elements';
import { lastNameOf } from '../utils/file-paths.ts';

const props = defineProps<{ filePath: string }>();

const playerRef = ref<MediaPlayerElement | null>(null);

function restoreSavedTime() {
  const saved = savedTimes.get(props.filePath);
  if (!saved || !playerRef.value) return;
  playerRef.value.currentTime = saved;
}

onBeforeUnmount(() => {
  const at = playerRef.value?.currentTime;
  if (at) savedTimes.set(props.filePath, at);
});

// The local-file:// URL carries the path in a query param, so Vidstack cannot
// infer the media type from the URL extension — it must be set explicitly.
const MIME_TYPES: Record<string, string> = {
  mp4: 'video/mp4',
  m4v: 'video/mp4',
  mov: 'video/quicktime',
  webm: 'video/webm',
  ogv: 'video/ogg',
  ogg: 'video/ogg',
};

const source = computed(() => ({
  src: `local-file://file?path=${encodeURIComponent(props.filePath)}`,
  type: MIME_TYPES[props.filePath.split('.').pop()?.toLowerCase() ?? ''] ?? 'video/mp4',
}));
</script>

<style scoped>
/* Casting needs a script from Google, and the window loads none but the app's own */
:deep(.vds-google-cast-button) {
  display: none;
}
</style>
