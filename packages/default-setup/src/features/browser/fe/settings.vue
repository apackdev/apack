<template>
  <div class="max-w-3xl space-y-3">
    <Switch
      label="Open links in the built-in browser"
      hint="Otherwise they open in your system’s browser."
      :model-value="settings?.openLinksInApp ?? true"
      @update:model-value="emit('update-setting', { path: ['openLinksInApp'], value: $event })"
    />
    <Switch
      label="Show the bookmarks bar"
      hint="Under the address, once there is a bookmark."
      :model-value="settings?.showBookmarksBar ?? true"
      @update:model-value="emit('update-setting', { path: ['showBookmarksBar'], value: $event })"
    />
  </div>
</template>

<script setup lang="ts">
import Switch from '@apackdev/ui/design/Switch';
import type { BrowserSettings } from '../be/types.ts';
import type { SettingUpdate } from '@apackdev/sdk/types';

defineProps<{ settings?: BrowserSettings }>();
const emit = defineEmits<{ 'update-setting': [SettingUpdate<BrowserSettings>] }>();
</script>
