<template>
  <Popover v-model:open="open" label="Scripts" side="top" align="end" content-class="w-80">
    <template #trigger><IconButton :icon="Play" label="Run script" size="sm" /></template>
    <template #default="{ close }">
      <div class="flex items-center justify-between border-b border-line py-1.5 pl-3 pr-2">
        <h2 class="text-sm font-medium">Scripts</h2>
        <IconButton :icon="Pencil" label="Edit scripts" size="sm" :pressed="isEditing" @click="isEditing = !isEditing" />
      </div>

      <template v-if="isEditing">
        <ReorderList :items="scripts" :name-of="({ label }) => label" class="max-h-72 gap-1 overflow-y-auto p-2" @reorder="change">
          <template #default="{ item: script, handle }">
            <div class="flex items-start gap-2 rounded bg-raised px-2 py-1.5">
              <ReorderHandle v-bind="handle" class="mt-1" />
              <div class="flex min-w-0 flex-1 flex-col gap-0.5">
                <TextField
                  v-for="{ field, name, look } in FIELDS"
                  :key="field"
                  bare
                  hide-label
                  :label="`${name} of ${script.label}`"
                  :class="look"
                  :model-value="written[script.id]?.[field] ?? script[field]"
                  @update:model-value="(text) => (written[script.id] = { ...written[script.id], [field]: text })"
                  @change="keepWritten"
                  @keydown.esc="drop($event, script)"
                />
              </div>
              <IconButton :icon="X" size="sm" :label="`Delete ${script.label}`" @click="remove(script, $event)" />
            </div>
          </template>
        </ReorderList>
        <form class="flex items-center gap-2 border-t border-line py-2 pl-3 pr-2" @submit.prevent="add">
          <div class="flex min-w-0 flex-1 flex-col gap-1">
            <TextField ref="newName" v-model="added.label" size="sm" hide-label label="New script's name" placeholder="Name" />
            <TextField v-model="added.command" size="sm" hide-label class="font-mono" label="New script's command" placeholder="Command" />
          </div>
          <IconButton type="submit" :icon="Plus" size="sm" label="Add script" :disabled="!isComplete(added)" />
        </form>
      </template>

      <ul v-else-if="scripts.length" class="max-h-72 overflow-y-auto p-1">
        <li v-for="(script, index) in scripts" :key="script.id" class="flex items-center gap-1">
          <Tooltip :text="script.command" side="left" repeats>
            <RowButton :autofocus="index === 0" @click="close(() => emit('run', script))">
              {{ script.label }} <span class="ml-1 font-mono text-xs text-fg-subtle">{{ script.command }}</span>
            </RowButton>
          </Tooltip>
          <IconButton
            :icon="SquarePlus"
            size="sm"
            :label="`Run ${script.label} in a new terminal`"
            @click="close(() => emit('run-new', script))"
          />
          <CopyButton :text="script.command" :label="`Copy the command of ${script.label}`" />
        </li>
      </ul>
      <p v-else class="px-3 py-4 text-center text-sm text-fg-subtle">No scripts yet. Click the pencil to add one.</p>
    </template>
  </Popover>
</template>

<script setup lang="ts">
import { nextTick, ref, useTemplateRef, watch } from 'vue';
import { Pencil, Play, Plus, SquarePlus, X } from 'lucide-vue-next';
import type { SettingsWriteResult } from '@apackdev/sdk';
import { useSavedSetting } from '@apackdev/sdk/fe';
import { randomId } from '@apackdev/sdk/utils/pure';
import CopyButton from '@apackdev/ui/design/CopyButton';
import IconButton from '@apackdev/ui/design/IconButton';
import Popover from '@apackdev/ui/design/Popover';
import ReorderHandle from '@apackdev/ui/design/ReorderHandle';
import ReorderList from '@apackdev/ui/design/ReorderList';
import RowButton from '@apackdev/ui/design/RowButton';
import TextField from '@apackdev/ui/design/TextField';
import Tooltip from '@apackdev/ui/design/Tooltip';
import type { TerminalScript } from '#features/terminal/be/types.ts';

/** The commands the person saved to run in a terminal, and where they write them */
const props = defineProps<{
  scripts: TerminalScript[];
  save: (scripts: TerminalScript[]) => Promise<SettingsWriteResult>;
}>();

const emit = defineEmits<{
  /** In the terminal that is shown, and in one of its own */
  'run': [script: TerminalScript];
  'run-new': [script: TerminalScript];
}>();

const open = ref(false);
const isEditing = ref(false);
const { value: scripts, change } = useSavedSetting(
  () => props.scripts,
  (scripts) => props.save(scripts),
);

type Written = Pick<TerminalScript, 'label' | 'command'>;
const FIELDS = [
  { field: 'label', name: 'Name', look: 'text-sm' },
  { field: 'command', name: 'Command', look: 'font-mono text-xs' },
] as const;

/** What is being written of a script, by its id: kept once its field is left, and dropped with Escape */
const written = ref<Record<string, Partial<Written>>>({});
const added = ref<Written>({ label: '', command: '' });
const newName = useTemplateRef('newName');
const isComplete = ({ label, command }: Written) => Boolean(label.trim() && command.trim());

/** A script is changed where it is: its row is drawn from this very object, and keeps the focus. What was emptied stays as it was */
function keepWritten() {
  let isOther = false;
  for (const script of scripts.value) {
    for (const { field } of FIELDS) {
      const text = written.value[script.id]?.[field]?.trim();
      if (!text || text === script[field]) continue;
      script[field] = text;
      isOther = true;
    }
  }
  written.value = {};
  if (isOther) change([...scripts.value]);
}

/** Escape closes the whole of it where nothing was being written */
function drop(event: KeyboardEvent, { id }: TerminalScript) {
  if (!written.value[id]) return;
  event.preventDefault();
  delete written.value[id];
}

/** Its button goes with it, so the focus moves to that of the next, or to where one is added */
async function remove(script: TerminalScript, { currentTarget }: Event) {
  const row = (currentTarget as HTMLElement).closest('li')!;
  const next = row.nextElementSibling ?? row.previousElementSibling;
  change(scripts.value.filter((each) => each !== script));
  await nextTick();
  const other = next && [...next.querySelectorAll('button')].at(-1);
  if (other) other.focus();
  else newName.value?.focus();
}

function add() {
  const { label, command } = added.value;
  change([...scripts.value, { id: randomId(), label: label.trim(), command: command.trim() }]);
  added.value = { label: '', command: '' };
  newName.value?.focus();
}

watch(open, (isOpen) => {
  if (isOpen) return;
  keepWritten();
  isEditing.value = false;
  added.value = { label: '', command: '' };
});
</script>
