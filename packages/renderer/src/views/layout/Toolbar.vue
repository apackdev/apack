<template>
  <!-- A right click offers which surfaces are shown, as the app's own page of the settings does -->
  <ContextMenu label="Show in toolbar" :items="shown">
    <div class="flex h-full w-[72px] shrink-0 flex-col border-r border-line bg-base" :style="{ zoom: 1 / zoomFactor }">
      <div class="window-drag flex shrink-0 items-center justify-center border-b border-line" :style="{ height: `${42 * zoomFactor}px` }">
        <WindowControls />
      </div>
      <div class="flex shrink-0 flex-col items-center gap-2 border-b border-line py-2">
        <!-- Each button has a name in CSS, for what a pack has stand beside it (`docs/authoring-packs.md`) -->
        <IconButton
          :icon="Search"
          label="Search everything"
          size="lg"
          side="right"
          :shortcut="searchShortcut"
          style="anchor-name: --toolbar-search"
          @click="emit('search')"
        />
        <AttentionButton
          :items="attention"
          :problems="attentionProblems"
          :next-shortcut="nextShortcut"
          @open="(key) => emit('openAttention', key)"
        />
      </div>
      <nav aria-label="Views" class="flex min-h-0 flex-1 flex-col">
        <div class="my-2 flex min-h-0 flex-1 flex-col items-center gap-6 overflow-y-auto scrollbar-none">
          <ToolbarSurface
            v-for="surface in others"
            :key="surface.id"
            :surface="surface"
            :is-open="surface.id === activeSurface?.id"
            @open="open(surface)"
            @hide="emit('setVisible', surface.id, false)"
          />
        </div>
        <div class="flex flex-col items-center gap-6 border-t border-line py-6">
          <ToolbarSurface
            v-for="surface in pinned"
            :key="surface.id"
            :surface="surface"
            :is-open="surface.id === activeSurface?.id"
            @open="open(surface)"
            @hide="emit('setVisible', surface.id, false)"
          />
        </div>
      </nav>
      <div v-if="isDev" class="mb-3 flex justify-center pb-3 pt-1"><Badge tone="warning">DEV</Badge></div>
    </div>
  </ContextMenu>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue';
import { Puzzle, Search } from 'lucide-vue-next';
import { HOST, type SurfaceNavigationItem, type WindowAttention } from '@apackdev/host/fe';
import type { Shortcut } from '@apackdev/sdk/utils/pure';
import Badge from '@apackdev/ui/design/Badge';
import ContextMenu from '@apackdev/ui/design/ContextMenu';
import IconButton from '@apackdev/ui/design/IconButton';
import type { MenuItem } from '@apackdev/ui/design/Menu';
import type { Surface } from '@/types';
import AttentionButton from '@/views/attention/AttentionButton.vue';
import ToolbarSurface from './ToolbarSurface.vue';
import WindowControls from './WindowControls.vue';

const props = defineProps<{
  /** The surface that is open, once it is the one the window opens with */
  activeSurface?: Pick<Surface, 'id'>;
  surfaces: SurfaceNavigationItem[];
  /** What needs the person, and what keeps a feature from saying so */
  attention: readonly WindowAttention[];
  attentionProblems: readonly string[];
  /** The keys that search everything */
  searchShortcut?: Shortcut;
  /** The keys that go to what needs the person next */
  nextShortcut?: Shortcut;
}>();
const emit = defineEmits<{
  search: [];
  openAttention: [key: string];
  selectSurface: [id: string];
  openSurface: [id: string];
  setVisible: [id: string, visible: boolean];
}>();

const isDev = import.meta.env.DEV;

const visible = computed(() => props.surfaces.filter((surface) => surface.visible));
const pinned = computed(() => visible.value.filter((surface) => surface.isPinned));
const others = computed(() => visible.value.filter((surface) => !surface.isPinned));

// One that isn't loaded opens through the shell, which waits for its pack or says why it can't
const open = ({ id, loaded }: SurfaceNavigationItem) => (loaded ? emit('selectSurface', id) : emit('openSurface', id));

const shown = computed((): MenuItem[] => {
  const rows = props.surfaces.map((surface): MenuItem => ({
    label: surface.label,
    icon: surface.icon ?? Puzzle,
    checked: surface.visible,
    // Without it there would be no way back
    disabled: surface.id === HOST.settings,
    staysOpen: true,
    run: () => emit('setVisible', surface.id, !surface.visible),
  }));
  const firstPinned = props.surfaces.findIndex((surface) => surface.isPinned);
  return firstPinned > 0 ? rows.toSpliced(firstPinned, 0, { separator: true }) : rows;
});

// It is drawn against the page's zoom, for a Mac's window buttons to stay in their place over it
const zoomFactor = ref(1);
function readZoom() {
  const zoom = window.electronAPI?.zoom;
  zoomFactor.value = zoom?.getZoomFactor() ?? 1;
  zoom?.notifyZoomChanged?.(zoomFactor.value);
}
onMounted(() => {
  readZoom();
  window.addEventListener('resize', readZoom);
});
onUnmounted(() => window.removeEventListener('resize', readZoom));
</script>
