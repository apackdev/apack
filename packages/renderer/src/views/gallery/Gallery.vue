<template>
  <div class="min-h-screen bg-surface text-sm text-fg">
    <header class="sticky top-0 z-panel flex h-header items-center gap-4 border-b border-line bg-base px-6">
      <!-- A window of the app has them over its page. A browser has its own -->
      <WindowControls v-if="isInApp" />
      <h1 class="text-base font-medium">The kit</h1>
      <nav aria-label="Parts" class="flex flex-1 gap-3 text-xs">
        <a v-for="{ id, name } in PARTS" :key="id" :href="`#${id}`" class="text-fg-muted hover:text-fg">{{ name }}</a>
      </nav>
      <Segmented label="Theme" hide-label size="sm" :model-value="theme" :options="THEMES" @update:model-value="draw" />
    </header>
    <!-- Isolated, so that what lies over an example's own content still goes under the header -->
    <main class="isolate mx-auto flex max-w-6xl flex-col gap-12 px-6 py-8">
      <section v-for="{ id, name, part } in PARTS" :id="id" :key="id" :aria-labelledby="`${id}-name`" class="scroll-mt-16">
        <h2 :id="`${id}-name`" class="mb-4 text-lg font-medium">{{ name }}</h2>
        <div class="grid grid-cols-2 items-start gap-4"><component :is="part" /></div>
      </section>
    </main>
    <ShellPrompts />
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue';
import type { ThemeName } from '@apackdev/ui/theme';
import Segmented from '@apackdev/ui/design/Segmented';
import WindowControls from '@/views/layout/WindowControls.vue';
import ShellPrompts from '@/views/prompts/ShellPrompts.vue';
import Buttons from './Buttons.vue';
import Choices from './Choices.vue';
import Colors from './Colors.vue';
import Editors from './Editors.vue';
import Fields from './Fields.vue';
import Lists from './Lists.vue';
import Marks from './Marks.vue';
import Overlays from './Overlays.vue';
import Pages from './Pages.vue';

const PARTS = [
  { id: 'colors', name: 'Colors and sizes', part: Colors },
  { id: 'buttons', name: 'To press', part: Buttons },
  { id: 'fields', name: 'To fill in', part: Fields },
  { id: 'choices', name: 'To choose from', part: Choices },
  { id: 'marks', name: 'To look at', part: Marks },
  { id: 'overlays', name: 'Over the page', part: Overlays },
  { id: 'lists', name: 'Many at once', part: Lists },
  { id: 'pages', name: 'Parts of a page', part: Pages },
  { id: 'editors', name: 'Text and code', part: Editors },
];
const THEMES: { value: ThemeName; label: string }[] = [
  { value: 'dark', label: 'Dark' },
  { value: 'light', label: 'Light' },
];

const isInApp = window.electronAPI !== undefined;

/** In the address too, so that a reload and a picture of the page are in the theme that was chosen */
const theme = ref<ThemeName>(new URLSearchParams(location.search).get('theme') === 'light' ? 'light' : 'dark');
function draw(chosen: ThemeName) {
  theme.value = chosen;
  document.documentElement.dataset.theme = chosen;
  history.replaceState(null, '', `?theme=${chosen}${location.hash}`);
}
draw(theme.value);
</script>
