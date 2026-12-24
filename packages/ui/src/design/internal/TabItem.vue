<template>
  <div
    role="tab"
    :data-tab="tab.id"
    :aria-selected="isActive"
    :aria-label="isRenaming ? undefined : spoken"
    :aria-keyshortcuts="shortcuts"
    :tabindex="isReached ? 0 : -1"
    :title="tab.title"
    :draggable="(isDraggable && !isRenaming) || undefined"
    class="group/tab relative flex h-8 max-w-52 shrink-0 cursor-default select-none items-center gap-1.5 border-r border-line px-2.5 text-sm transition-colors duration-fast"
    :class="[isActive ? 'bg-surface text-fg' : 'text-fg-muted hover:bg-hover hover:text-fg', isDragged && 'opacity-50']"
  >
    <span
      v-if="isActive || tag"
      class="pointer-events-none absolute inset-x-0 h-0.5"
      :class="isActive ? 'top-0' : 'bottom-0 opacity-60'"
      :style="{ background: tag ? `rgb(var(--tag-${tag}))` : 'rgb(var(--accent))' }"
      aria-hidden="true"
    />
    <span
      v-if="closable || tab.isBusy || tab.icon || $slots.icon"
      class="relative inline-flex h-4 w-4 shrink-0 items-center justify-center"
    >
      <span class="inline-flex" :class="closable && 'group-focus-within/tab:invisible group-hover/tab:invisible'">
        <Spinner v-if="tab.isBusy" size="sm" />
        <slot v-else name="icon" :tab="tab"><component :is="tab.icon" v-if="tab.icon" :size="14" aria-hidden="true" /></slot>
      </span>
      <!-- Delete closes the tab the keys are on, so this is the mouse's alone -->
      <button
        v-if="closable"
        type="button"
        tabindex="-1"
        aria-hidden="true"
        class="invisible absolute inset-0 inline-flex items-center justify-center rounded text-fg-muted hover:bg-line-strong hover:text-fg group-focus-within/tab:visible group-hover/tab:visible"
        @click.stop="emit('close')"
      >
        <X :size="13" />
      </button>
    </span>
    <RenameField v-if="isRenaming" :name="tab.name" label="Tab name" @rename="emit('rename', $event)" @end="emit('renamed', $event)" />
    <span v-else class="min-w-0 truncate" :class="tab.isPreview && 'italic'">{{ tab.name }}</span>
    <slot v-if="!isRenaming" name="after" :tab="tab" />
    <span v-if="tab.isUnsaved" class="h-1.5 w-1.5 shrink-0 rounded-full bg-warning" title="Unsaved changes" aria-hidden="true" />
    <button
      v-if="tab.isPinned"
      type="button"
      tabindex="-1"
      aria-hidden="true"
      title="Unpin"
      class="inline-flex shrink-0 items-center rounded p-0.5 text-fg-subtle hover:bg-line-strong hover:text-fg"
      @click.stop="emit('unpin')"
    >
      <Pin :size="11" />
    </button>
    <span
      v-if="mark"
      class="pointer-events-none absolute inset-y-0 z-panel w-0.5 bg-accent"
      :class="mark === 'before' ? '-left-px' : '-right-px'"
      aria-hidden="true"
    />
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { Pin, X } from 'lucide-vue-next';
import type { TagNumber } from '../Badge.vue';
import Spinner from '../Spinner.vue';
import RenameField from '../RenameField.vue';
import type { StripTab } from './tab-rows.ts';

const props = defineProps<{
  tab: StripTab;
  isActive: boolean;
  /** The one of the strip that Tab goes to */
  isReached: boolean;
  isRenaming: boolean;
  isDraggable: boolean;
  isDragged: boolean;
  /** The colour of the group it is in */
  tag: TagNumber | undefined;
  mark: 'before' | 'after' | undefined;
  shortcuts: string | undefined;
}>();

const emit = defineEmits<{ close: []; unpin: []; rename: [name: string]; renamed: [byKey: boolean] }>();

defineSlots<{ icon?(scope: { tab: StripTab }): unknown; after?(scope: { tab: StripTab }): unknown }>();

// A pinned tab is unpinned first, so that a slip of the mouse doesn't close it
const closable = computed(() => !props.tab.isPinned);
const spoken = computed(() =>
  [props.tab.name, props.tab.isUnsaved && 'not saved', props.tab.isBusy && 'working', props.tab.isPinned && 'pinned']
    .filter(Boolean)
    .join(', '),
);
</script>
