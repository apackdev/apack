<template>
  <ContextMenu :label="surface.label" :items="items">
    <IconButton
      :icon="surface.icon ?? Puzzle"
      :label="surface.loaded ? surface.label : `${surface.label} (not loaded yet)`"
      size="lg"
      side="right"
      :current="isOpen"
      :class="{ 'opacity-50': !surface.loaded }"
      :style="{ anchorName: `--toolbar-${surface.id.replace('/', '-')}` }"
      @click="open"
    />
  </ContextMenu>
</template>

<script setup lang="ts">
// A surface in the toolbar: opened with a click, in a window of its own with ⌘ held
import { computed } from 'vue';
import { CircleHelp, ExternalLink, EyeOff, Puzzle, Settings } from 'lucide-vue-next';
import { HOST, type SurfaceNavigationItem } from '@apackdev/host/fe';
import { openSettings } from '@apackdev/sdk/fe';
import ContextMenu from '@apackdev/ui/design/ContextMenu';
import IconButton from '@apackdev/ui/design/IconButton';
import type { MenuItem } from '@apackdev/ui/design/Menu';
import { useHasSettings } from '@/runtime/settings';
import { popOut } from '@/views/layout/popout';
import { useContextualHelp } from '@/views/settings/contextual-help';

const props = defineProps<{ surface: SurfaceNavigationItem; isOpen: boolean }>();
const emit = defineEmits<{ open: []; hide: [] }>();

const { hasHelp, openFeatureHelp } = useContextualHelp();
const hasSettings = useHasSettings();

const items = computed((): MenuItem[] => {
  const { id, label } = props.surface;
  const popsOut: MenuItem = { label: 'Open in new window', icon: ExternalLink, run: () => void popOut(props.surface) };
  if (id === HOST.settings) return [popsOut];
  return [
    ...(hasHelp(id) ? [{ label: `${label} help`, icon: CircleHelp, run: () => openFeatureHelp(id) }] : []),
    popsOut,
    { label: `Hide ${label}`, icon: EyeOff, run: () => emit('hide') },
    ...(hasSettings(id)
      ? [{ label: `${label} settings`, icon: Settings, run: () => openSettings({ kind: 'feature', featureRef: id }) }]
      : []),
  ];
});

function open(event: MouseEvent) {
  if (event.metaKey || event.ctrlKey) void popOut(props.surface);
  else emit('open');
}
</script>
