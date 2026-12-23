<template>
  <Teleport to="body">
    <div
      v-if="isPopupVisible"
      ref="popupEl"
      class="fixed z-popover max-h-72 min-w-56 max-w-80 overflow-y-auto rounded-lg border border-line-strong bg-overlay p-1 text-sm shadow-popover"
      :style="popupStyle"
    >
      <div v-if="filteredCommands.length > 0" :id="listId" role="listbox" aria-label="Commands">
        <div
          v-for="(cmd, index) in filteredCommands"
          :id="optionId(index)"
          :key="cmd.name"
          role="option"
          tabindex="-1"
          :aria-selected="index === selectedIndex"
          class="cursor-pointer truncate rounded px-2.5 py-1.5 font-medium"
          :class="index === selectedIndex ? 'bg-selected text-fg' : 'text-fg-muted'"
          @mousedown.prevent="selectCommand(cmd)"
          @mouseenter="selectedIndex = index"
        >
          /{{ cmd.name }}
        </div>
      </div>
      <p v-else class="px-2.5 py-2 text-center text-fg-subtle">No matching commands</p>
    </div>
  </Teleport>
</template>

<script setup lang="ts">
import { ref, computed, watch, onMounted, onBeforeUnmount, nextTick, useId } from 'vue';
import type { Editor } from '@tiptap/core';
import { commandSuggestionKey, COMMAND_TRIGGER_POS } from './extensions/command-suggestion.ts';
import { useCommandItems } from './composables/useCommandItems.ts';
import type { PackCommand } from '@apackdev/sdk/commands';

const props = defineProps<{
  editor: Editor;
}>();

const selectedIndex = ref(0);
const listId = useId();
const optionId = (index: number) => `${listId}-${index}`;
const popupEl = ref<HTMLElement | null>(null);
const popupStyle = ref<Record<string, string>>({ bottom: '0px', left: '0px' });

const suggestionState = computed(() => {
  return props.editor ? commandSuggestionKey.getState(props.editor.state) : undefined;
});

const isActive = computed(() => suggestionState.value?.active ?? false);
const query = computed(() => suggestionState.value?.query ?? '');
const selectedCommand = computed(() => suggestionState.value?.selectedCommand ?? null);

const isPopupVisible = computed(() => isActive.value && !selectedCommand.value);

const { commands: filteredCommands } = useCommandItems(query);

watch(filteredCommands, () => {
  selectedIndex.value = 0;
});

// The editor keeps the focus, so it is what tells a screen reader which command is highlighted
watch(
  [isPopupVisible, filteredCommands, selectedIndex],
  () => {
    if (props.editor.isDestroyed) return;
    const { dom } = props.editor.view;
    if (isPopupVisible.value && filteredCommands.value.length > 0) {
      dom.setAttribute('aria-controls', listId);
      dom.setAttribute('aria-activedescendant', optionId(selectedIndex.value));
    } else {
      dom.removeAttribute('aria-controls');
      dom.removeAttribute('aria-activedescendant');
    }
  },
  { flush: 'post' },
);

function updatePosition() {
  if (!isPopupVisible.value || !suggestionState.value) return;

  try {
    const coords = props.editor.view.coordsAtPos(COMMAND_TRIGGER_POS);
    popupStyle.value = {
      bottom: `${window.innerHeight - coords.top + 4}px`,
      left: `${coords.left}px`,
    };
  } catch {
    // Position might be invalid during transitions
  }
}

watch(isPopupVisible, (visible) => {
  if (visible) {
    nextTick(updatePosition);
  }
});

onMounted(() => {
  window.addEventListener('scroll', updatePosition, true);
  window.addEventListener('resize', updatePosition);
});

onBeforeUnmount(() => {
  window.removeEventListener('scroll', updatePosition, true);
  window.removeEventListener('resize', updatePosition);
});

function handleClickOutside(event: MouseEvent) {
  if (!isPopupVisible.value) return;
  const target = event.target as Node;
  if (popupEl.value?.contains(target)) return;
  deactivateAndClean();
}

watch(isPopupVisible, (visible) => {
  if (visible) {
    document.addEventListener('mousedown', handleClickOutside, true);
  } else {
    document.removeEventListener('mousedown', handleClickOutside, true);
  }
});

function scrollToSelected() {
  nextTick(() => {
    popupEl.value?.querySelector('.is-selected')?.scrollIntoView({ block: 'nearest' });
  });
}

function handleKeyDown(event: KeyboardEvent) {
  if (!isPopupVisible.value) return;

  const maxIndex = filteredCommands.value.length - 1;

  switch (event.key) {
    case 'ArrowDown':
      event.preventDefault();
      event.stopPropagation();
      selectedIndex.value = Math.min(selectedIndex.value + 1, maxIndex);
      scrollToSelected();
      break;

    case 'ArrowUp':
      event.preventDefault();
      event.stopPropagation();
      selectedIndex.value = Math.max(selectedIndex.value - 1, 0);
      scrollToSelected();
      break;

    case 'Enter':
    case 'Tab':
    case 'ArrowRight':
      event.preventDefault();
      event.stopPropagation();
      {
        const cmd = filteredCommands.value[selectedIndex.value];
        if (cmd) selectCommand(cmd);
      }
      break;
  }
}

watch(
  isPopupVisible,
  (visible) => {
    try {
      if (visible) {
        props.editor.view.dom.addEventListener('keydown', handleKeyDown, true);
      } else {
        props.editor.view.dom.removeEventListener('keydown', handleKeyDown, true);
      }
    } catch (err) {
      console.warn('[command-suggestion-popup] failed to (un)register keydown listener', err);
    }
  },
  { immediate: true },
);

onBeforeUnmount(() => {
  try {
    props.editor.view.dom.removeEventListener('keydown', handleKeyDown, true);
  } catch (err) {
    console.warn('[command-suggestion-popup] failed to remove keydown listener', err);
  }
  document.removeEventListener('mousedown', handleClickOutside, true);
});

function selectCommand(cmd: PackCommand) {
  const state = suggestionState.value;
  if (!state) return;

  const from = COMMAND_TRIGGER_POS;
  const to = props.editor.state.selection.head;
  const commandText = `/${cmd.name} `;

  const { tr } = props.editor.state;
  tr.replaceWith(from, to, props.editor.state.schema.text(commandText));
  tr.setMeta(commandSuggestionKey, {
    active: true,
    query: '',
    selectedCommand: cmd,
  });

  props.editor.view.dispatch(tr);
  selectedIndex.value = 0;
}

function deactivateAndClean() {
  const state = suggestionState.value;
  if (!state) return;

  const from = COMMAND_TRIGGER_POS;
  const to = props.editor.state.selection.head;

  const { tr } = props.editor.state;
  tr.delete(from, to);
  tr.setMeta(commandSuggestionKey, { deactivate: true });
  props.editor.view.dispatch(tr);
}
</script>
