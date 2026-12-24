<template>
  <Popover
    v-model:open="open"
    label="Quick prompts"
    :align="anchor ? 'center' : 'start'"
    :side="anchor ? 'bottom' : 'top'"
    :anchor="anchor"
    content-class="w-96"
  >
    <template #trigger>
      <IconButton
        :icon="Sparkle"
        label="Quick prompts"
        :shortcut="shortcut"
        class="!hidden @md:!inline-flex"
        @pointerdown="rememberFocus"
      />
    </template>
    <template #default="{ close }">
      <!-- What is pressed in it that takes no focus leaves the focus here, where the numbers are heard -->
      <!-- eslint-disable-next-line vuejs-accessibility/no-static-element-interactions -- the numbers, whatever in it has the focus -->
      <div class="flex min-h-0 flex-col outline-none" tabindex="-1" @keydown="takeByNumber($event, close)">
        <div class="flex items-center justify-between border-b border-line py-1.5 pl-3 pr-2">
          <h2 class="text-sm font-medium">Quick prompts</h2>
          <IconButton :icon="Pencil" label="Edit prompts" size="sm" :pressed="isEditing" @click="isEditing = !isEditing" />
        </div>

        <template v-if="isEditing">
          <ReorderList :items="prompts" :name-of="nameOf" class="max-h-72 gap-1 overflow-y-auto p-2" @reorder="keep">
            <template #default="{ item: prompt, handle }">
              <div class="flex items-start gap-2 rounded bg-raised px-2 py-1.5">
                <ReorderHandle v-bind="handle" class="mt-1" />
                <TextArea
                  class="flex-1"
                  bare
                  hide-label
                  :label="`Edit ${nameOf(prompt)}`"
                  :rows="1"
                  :max-rows="6"
                  :model-value="typed[prompt.id] ?? prompt.text"
                  @update:model-value="(text) => write(prompt, text)"
                />
                <IconButton :icon="X" size="sm" :label="`Delete ${nameOf(prompt)}`" @click="remove(prompt)" />
              </div>
            </template>
          </ReorderList>
          <div class="flex items-end gap-2 border-t border-line px-3 py-2">
            <TextArea
              v-model="added"
              class="flex-1"
              bare
              hide-label
              label="New prompt"
              placeholder="Add a prompt…"
              :rows="1"
              :max-rows="6"
              @keydown.enter.exact.prevent="add"
            />
            <IconButton :icon="Plus" size="sm" label="Add prompt" :disabled="!added.trim()" @click="add" />
          </div>
        </template>

        <ul v-else-if="prompts.length" class="max-h-72 overflow-y-auto p-1">
          <li v-for="(prompt, index) in prompts" :key="prompt.id" class="flex items-center gap-1">
            <Tooltip :text="prompt.text" side="right" repeats :disabled="!isCut(prompt)">
              <RowButton :autofocus="index === 0" @click="insert(prompt, close)">
                <template #icon><span class="w-3 shrink-0 text-xs text-fg-subtle">{{ index + 1 }}</span></template>
                {{ nameOf(prompt) }}
              </RowButton>
            </Tooltip>
            <CopyButton :text="prompt.text" :label="`Copy ${nameOf(prompt)}`" />
          </li>
        </ul>
        <p v-else class="px-3 py-4 text-center text-sm text-fg-subtle">No quick prompts yet. Click the pencil to add one.</p>
      </div>
    </template>
  </Popover>
</template>

<script setup lang="ts">
import { ref, watch } from 'vue';
import { Pencil, Plus, Sparkle, X } from 'lucide-vue-next';
import { pasteIntoElement, useSavedSetting } from '@apackdev/sdk/fe';
import type { SettingsWriteResult } from '@apackdev/sdk/types';
import { randomId, type Shortcut } from '@apackdev/sdk/utils/pure';
import { useDebouncedSave } from '@apackdev/ui/composables/useDebounce';
import CopyButton from '@apackdev/ui/design/CopyButton';
import IconButton from '@apackdev/ui/design/IconButton';
import Popover from '@apackdev/ui/design/Popover';
import ReorderHandle from '@apackdev/ui/design/ReorderHandle';
import ReorderList from '@apackdev/ui/design/ReorderList';
import RowButton from '@apackdev/ui/design/RowButton';
import TextArea from '@apackdev/ui/design/TextArea';
import Tooltip from '@apackdev/ui/design/Tooltip';
import type { QuickPrompt } from '../../be/types.ts';

/** The user's short prompts: one is put into what they are writing, by a press or by its number */
const props = defineProps<{
  prompts: QuickPrompt[];
  save: (prompts: QuickPrompt[]) => Promise<SettingsWriteResult>;
  /** Whether a number puts the prompt into the text, or copies it */
  insertOnNumberKey?: boolean;
  /** Where it opens when that isn't at its button */
  anchor?: { getBoundingClientRect(): DOMRect };
  /** The chat's own text, which takes the prompt where no other text had the focus */
  chatText?: () => HTMLElement | null;
  /** The keys that open it too */
  shortcut?: Shortcut;
}>();

const open = defineModel<boolean>('open', { default: false });
const isEditing = ref(false);

const { value: prompts, change } = useSavedSetting(
  () => props.prompts,
  (prompts) => props.save(prompts),
);

/** Its first line, which is what a row has room for, and of a long one only its start */
const nameOf = ({ text }: QuickPrompt) => text.split('\n')[0]!;
const isCut = ({ text }: QuickPrompt) => text.includes('\n') || text.length > 40;

// ─── Taking one ─────────────────────────────────────────────────────
/** What had the focus before this opened. Its button is pressed with the focus still there, and has it by the time it opens */
let focusedBefore: Element | null = null;
function rememberFocus() {
  focusedBefore = document.activeElement;
}
watch(
  open,
  (isOpen) => {
    if (isOpen) {
      if (!focusedBefore) rememberFocus();
      return;
    }
    focusedBefore = null;
    keepNow();
    isEditing.value = false;
    typed.value = {};
    added.value = '';
  },
  { flush: 'sync' },
);

type Close = (then?: () => void) => void;

function insert({ text }: QuickPrompt, close: Close) {
  const target = focusedBefore?.closest<HTMLElement>('input, textarea, [contenteditable="true"]') ?? props.chatText?.();
  close(() => target && pasteIntoElement(target, text));
}

function takeByNumber(event: KeyboardEvent, close: Close) {
  if (isEditing.value || event.metaKey || event.ctrlKey || event.altKey || !/^[1-9]$/.test(event.key)) return;
  const prompt = prompts.value[Number(event.key) - 1];
  if (!prompt) return;
  event.preventDefault();
  if (props.insertOnNumberKey) return insert(prompt, close);
  void navigator.clipboard.writeText(prompt.text);
  close();
}

// ─── Changing them ──────────────────────────────────────────────────
/** What is written of each while they are edited, by its id. One without a text stays what it was */
const typed = ref<Record<string, string>>({});
const added = ref('');

const { debounced: keepSoon, flush: keepNow, cancel } = useDebouncedSave(() => keep(prompts.value));

/** Saves them, with a text in them that is still being written. A prompt is changed where it is: its row is drawn from this very object, and keeps the focus */
function keep(next: readonly QuickPrompt[]) {
  cancel();
  for (const prompt of next) prompt.text = typed.value[prompt.id]?.trim() || prompt.text;
  change([...next]);
}

function write(prompt: QuickPrompt, text: string) {
  typed.value[prompt.id] = text;
  keepSoon();
}

const remove = ({ id }: QuickPrompt) => keep(prompts.value.filter((each) => each.id !== id));

function add() {
  const text = added.value.trim();
  if (!text) return;
  added.value = '';
  keep([...prompts.value, { id: randomId(), text }]);
}
</script>
