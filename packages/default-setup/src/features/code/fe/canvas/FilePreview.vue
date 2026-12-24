<template>
  <!-- A picture and a video have a ground of their own to stand out from. What says that there is nothing to show has the page's -->
  <div class="flex h-full items-center justify-center overflow-auto" :class="(kind === 'image' || isPlayable) && 'bg-sunken'">
    <img v-if="kind === 'image'" :src="content" :alt="name" class="max-h-full max-w-full object-contain p-4" />
    <VideoPlayer v-else-if="isPlayable" :key="path" :file-path="path" />
    <EmptyState v-else-if="kind === 'video'" :icon="Video" title="This video format can't be played in apack" :text="name">
      <Button size="sm" @click="openOutside">Open in video player</Button>
    </EmptyState>
    <EmptyState v-else :icon="FileWarning" title="Binary files can't be shown" :text="name" />
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { FileWarning, Video } from 'lucide-vue-next';
import Button from '@apackdev/ui/design/Button';
import EmptyState from '@apackdev/ui/design/EmptyState';
import { nativeVideoExtensions } from '../utils/file-icons.ts';
import { lastNameOf } from '../utils/file-paths.ts';
import VideoPlayer from './VideoPlayer.vue';

/** A file that is no text: a picture, a video, or neither */
const props = defineProps<{
  path: string;
  kind: 'image' | 'video' | 'binary';
  /** Of a picture, a URL that holds it */
  content: string;
}>();

const name = computed(() => lastNameOf(props.path));
const isPlayable = computed(() => props.kind === 'video' && nativeVideoExtensions.includes(name.value.split('.').at(-1)!.toLowerCase()));
const openOutside = () => window.electronAPI?.shell.openPath(props.path);
</script>
