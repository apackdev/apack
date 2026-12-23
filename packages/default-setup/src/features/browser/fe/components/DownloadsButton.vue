<template>
  <Popover label="Downloads" align="end" content-class="w-80">
    <template #trigger>
      <IconButton :icon="Download" label="Downloads">
        <span v-if="isUnderWay" class="absolute right-0.5 top-0.5 h-1.5 w-1.5 rounded-full bg-accent" aria-hidden="true" />
      </IconButton>
    </template>
    <ul class="min-h-0 overflow-y-auto p-1">
      <li v-for="download in downloads" :key="download.id" class="flex items-center gap-0.5 py-1 pl-2 pr-1">
        <p class="min-w-0 flex-1 text-sm">
          <span class="block truncate text-fg" :title="nameOf(download)">{{ nameOf(download) }}</span>
          <span class="block truncate text-xs" :class="download.state === 'interrupted' ? 'text-danger' : 'text-fg-muted'">
            {{ sizeOf(download) }}
          </span>
        </p>
        <IconButton
          v-if="download.state === 'completed'"
          :icon="FolderOpen"
          :label="`Show ${nameOf(download)} in its folder`"
          size="sm"
          side="left"
          @click="emit('show', download.path)"
        />
        <IconButton
          :icon="X"
          :label="download.state === 'progressing' ? `Stop ${nameOf(download)}` : `Remove ${nameOf(download)} from the list`"
          size="sm"
          side="left"
          @click="emit('remove', download.id)"
        />
      </li>
    </ul>
  </Popover>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { Download, FolderOpen, X } from 'lucide-vue-next';
import type { BrowserDownload } from '@apackdev/sdk/fe';
import IconButton from '@apackdev/ui/design/IconButton';
import Popover from '@apackdev/ui/design/Popover';
import { formatSize } from '@apackdev/ui/format';

const props = defineProps<{ downloads: readonly BrowserDownload[] }>();

const emit = defineEmits<{
  /** Its file is to be shown in its folder */
  show: [path: string];
  /** It is to leave the list, which stops one that is under way */
  remove: [id: number];
}>();

const isUnderWay = computed(() => props.downloads.some(({ state }) => state === 'progressing'));

const nameOf = ({ path }: BrowserDownload) => path.split(/[\\/]/).at(-1);

function sizeOf({ state, received, total }: BrowserDownload): string {
  if (state === 'interrupted') return 'It broke off';
  if (state === 'completed') return formatSize(received);
  return total > 0 ? `${formatSize(received)} of ${formatSize(total)}` : `${formatSize(received)} so far`;
}
</script>
