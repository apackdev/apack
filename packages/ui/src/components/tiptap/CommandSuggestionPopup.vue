<template>
  <SuggestionList
    v-if="isOpen"
    :editor="editor"
    :at="COMMAND_TRIGGER_POS"
    :items="items"
    :start="named?.id"
    label="Commands"
    none="No matching commands"
    :note="note"
    @choose="choose"
    @close="close"
  />
</template>

<script setup lang="ts">
import { computed, watch } from 'vue';
import type { Editor } from '@tiptap/core';
import { useExtensionState } from './composables/useExtensionState.ts';
import { closeCommands, commandSuggestionKey, COMMAND_TRIGGER_POS, type SlashCommand } from './extensions/command-suggestion.ts';
import SuggestionList from './SuggestionList.vue';

/** The commands a message can begin with, once it begins with a `/`, and what is said below them */
const props = defineProps<{ editor: Editor; commands: readonly SlashCommand[]; note?: string }>();
const emit = defineEmits<{
  /** The list opens, or closes */
  open: [isOpen: boolean];
}>();

const suggestion = useExtensionState(props.editor, commandSuggestionKey);
const isOpen = computed(() => suggestion.value.active && !suggestion.value.selectedCommand);
watch(isOpen, (isNow) => emit('open', isNow), { immediate: true });
/** Those whose name holds what is typed: the one that it is, those that begin with it, and the others */
const items = computed(() => {
  const typed = suggestion.value.query.toLowerCase();
  const rankOf = (name: string) => [name === typed, name.startsWith(typed), name.includes(typed)].indexOf(true);
  return props.commands
    .map((command) => {
      const { name, description, detail } = command;
      return { id: name, label: `/${name}`, description, detail, command, rank: rankOf(name.toLowerCase()) };
    })
    .filter(({ rank }) => rank >= 0)
    .sort((one, other) => one.rank - other.rank);
});

/** The one whose name is typed in full */
const named = computed(() => items.value.find(({ rank }) => rank === 0));

function choose({ command }: { command: SlashCommand }) {
  const end = COMMAND_TRIGGER_POS + '/'.length + suggestion.value.query.length;
  const tr = props.editor.state.tr.insertText(`/${command.name} `, COMMAND_TRIGGER_POS, end);
  props.editor.view.dispatch(tr.setMeta(commandSuggestionKey, { query: '', selectedCommand: command }));
}

/** A press elsewhere, as on the button that sends the message, is no word against a name that stands there in full */
function close(by: 'escape' | 'press') {
  if (by === 'press' && named.value) choose(named.value);
  else props.editor.view.dispatch(closeCommands(props.editor.state));
}
</script>
