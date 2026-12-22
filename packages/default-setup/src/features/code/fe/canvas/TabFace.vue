<!-- What a tab shows: its icon, its name or the field that renames it, and how it stands -->
<template>
  <!-- A click anywhere on it selects the tab, as pressing its name does -->
  <div
    role="presentation"
    :title="tab.path"
    class="flex items-center gap-2 py-2 text-sm transition-colors cursor-pointer select-none"
    :class="isActive ? 'text-neutral-100' : 'text-neutral-400'"
    @click="$emit('select')"
  >
    <component :is="icon" class="flex-shrink-0 w-4 h-4" />
    <input
      v-if="isRenaming"
      ref="nameInput"
      v-model="name"
      type="text"
      aria-label="Terminal name"
      @blur="finishRename"
      @keydown.enter.prevent="endByKey(finishRename)"
      @keydown.esc.prevent="endByKey(() => $emit('cancel-rename'))"
      @click.stop
      class="w-24 px-1 text-sm bg-neutral-800 border border-blue-500 rounded outline-none text-neutral-100"
    />
    <button
      v-else
      ref="nameButton"
      type="button"
      data-tab-name
      :aria-keyshortcuts="shortcuts"
      class="max-w-[150px] truncate"
      :class="tab.isPreview ? 'italic' : ''"
      :aria-current="isActive || undefined"
      @click.stop="$emit('select')"
      >{{ label }}</button
    >
    <TerminalTabBadge v-if="terminal" :terminal-id="terminal.id" />
    <button
      v-if="isPinned"
      type="button"
      class="ml-1 text-neutral-400 hover:text-neutral-200 transition-colors"
      title="Click to unpin"
      :aria-label="`Unpin ${label}`"
      @click.stop="$emit('unpin')"
    >
      <Pin class="w-3 h-3" />
    </button>
    <span v-if="fileStatus" role="img" :aria-label="fileStatus.label" :class="['w-2 h-2 rounded-full', fileStatus.color]" />
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, ref, useTemplateRef, watch, type Component } from 'vue';
import { Pin } from 'lucide-vue-next';
import type { OpenFile, TerminalTab } from '#features/code/fe/state.ts';
import type { ActionTab } from '#features/code/fe/features/actions/state.ts';
import type { PromptTab } from '#features/code/fe/features/prompts/state.ts';
import TerminalTabBadge from '../features/terminal/TerminalTabBadge.vue';

const props = defineProps<{
  tab: OpenFile | TerminalTab | ActionTab | PromptTab;
  icon: Component;
  label: string;
  isActive: boolean;
  isRenaming: boolean;
  /** Whether it shows the pin that unpins it */
  isPinned?: boolean;
  /** The keys the bar gives the tab, for its name to say */
  shortcuts?: string;
}>();

const emit = defineEmits<{
  select: [];
  unpin: [];
  rename: [name: string];
  'cancel-rename': [];
}>();

const terminal = computed(() => ('isTerminal' in props.tab ? props.tab.terminalInfo : undefined));
const fileStatus = computed(() => {
  const { tab } = props;
  if ('isTerminal' in tab || tab.isDiff) return null;
  if (tab.pendingSaveConflict) return { label: 'Changed on disk', color: 'bg-orange-500' };
  return tab.modified ? { label: 'Unsaved changes', color: 'bg-blue-500' } : null;
});

/** What is typed in the field that renames it */
const name = ref('');
const nameInput = useTemplateRef<HTMLInputElement>('nameInput');
const nameButton = useTemplateRef<HTMLButtonElement>('nameButton');

watch(
  () => props.isRenaming,
  (renaming) => {
    if (!renaming) return;
    name.value = props.label;
    // The context menu gives the focus back as it closes, so the field takes it once the menu is gone
    setTimeout(() => {
      nameInput.value?.focus();
      nameInput.value?.select();
    }, 50);
  },
);

const finishRename = () => {
  if (!props.isRenaming) return;
  const typed = name.value.trim();
  if (typed) emit('rename', typed);
  else emit('cancel-rename');
};

/** Ends the rename from the keyboard, which goes on from the tab's name */
const endByKey = async (end: () => void) => {
  end();
  await nextTick();
  nameButton.value?.focus();
};
</script>
