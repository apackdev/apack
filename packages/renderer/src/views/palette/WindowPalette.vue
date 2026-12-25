<template>
  <Palette
    v-if="palette.isOpen"
    :commands="palette.commands"
    :surfaces="surfaces"
    :open="shell.data.activeSurfaceId"
    :attention="shell.data.attention"
    :sources="sources"
    :ask="ask"
    :uses="shell.data.uses"
    :start-within="palette.within"
    @choose="(choice) => send({ type: 'CHOOSE', choice })"
    @close="send({ type: 'CLOSE_PALETTE' })"
  >
    <template #icon="{ row: { choice } }">
      <span v-if="choice.kind === 'hit' && choice.hit.icon">{{ choice.hit.icon }}</span>
      <component :is="iconOf(choice)" v-else :size="16" />
    </template>
  </Palette>
</template>

<script setup lang="ts">
// The palette, over whatever this window draws
import { computed, watch } from 'vue';
import { AppWindow, Ellipsis, Puzzle } from 'lucide-vue-next';
import { HOST, useHostState, type AskSource, type PaletteRow, type SearchSource } from '@apackdev/host/fe';
import { askFeature } from '@/runtime/search';
import { REASONS } from '@/views/attention/reasons';
import { useSurfaceNavigation } from '@/views/layout/surface-navigation';
import Palette from './Palette.vue';

const { state: shell, send } = useHostState('application');
const palette = computed(() => shell.value.data.palette);

/** Settings answers in the window, where its pages are and what is on each. They come after what the features find */
const SETTINGS: SearchSource = { ref: HOST.settings, label: 'Settings' };
const features = computed(() => shell.value.data.searchSources);
const sources = computed(() => [...features.value, SETTINGS]);
const ask: AskSource = async (source, args, signal) => {
  if (source.ref !== SETTINGS.ref) return askFeature(source, args, signal);
  const { searchSettings } = await import('@/views/settings/search');
  return { ok: true, value: searchSettings(args) };
};

const navigation = useSurfaceNavigation();
const surfaces = computed(() => navigation.value.map(({ id: ref, label }) => ({ ref, label })));

function iconOf(choice: PaletteRow['choice']) {
  if (choice.kind === 'more') return Ellipsis;
  if (choice.kind === 'attention') return REASONS[choice.item.reason].icon;
  const ref = choice.kind === 'command' ? choice.command.surface : choice.kind === 'surface' ? choice.surface : choice.source.ref;
  return ref === HOST.application ? AppWindow : (navigation.value.find(({ id }) => id === ref)?.icon ?? Puzzle);
}

// What was chosen is done, and a page of the browser has the keyboard again, once the dialog is gone: it gives the focus
// back as it goes, and would take it from where the choice led
watch(
  () => !palette.value.isOpen && Boolean(palette.value.chosen || palette.value.inPage),
  (isLeft) => isLeft && send({ type: 'PALETTE_CLOSED' }),
  { flush: 'post' },
);
</script>
