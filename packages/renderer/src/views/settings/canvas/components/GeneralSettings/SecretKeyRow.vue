<template>
  <div class="grid grid-cols-[24px,1fr,200px,80px] items-center gap-x-3" :data-testid="`secret-${secret.label}`">
    <input
      v-if="selectable"
      type="radio"
      :checked="secret.selected"
      :title="secret.selected ? 'Used for calls' : 'Use this key'"
      :aria-label="`Use the key ${secret.label}`"
      class="h-3.5 w-3.5 accent-blue-500"
      @change="choose"
    />
    <span v-else></span>

    <input
      v-if="renaming"
      v-model="label"
      aria-label="Key name"
      class="px-2 py-1 bg-neutral-800 border border-neutral-700/50 rounded-md text-white text-sm focus:outline-none focus:border-blue-500/50"
      @keyup.enter="saveLabel"
      @keyup.escape="cancelRename"
    />
    <button v-else class="text-left text-sm text-gray-200 hover:text-white" title="Rename" @click="startRename">
      {{ secret.label }}
      <span v-if="selectable && secret.selected" class="ml-1 text-[11px] text-blue-400/80">selected</span>
    </button>

    <div class="relative">
      <input
        v-if="replacing"
        v-model="value"
        :type="visible ? 'text' : 'password'"
        placeholder="Enter the new key"
        aria-label="New key"
        class="w-full pr-8 px-2 py-1 bg-neutral-800 border border-neutral-700/50 rounded-md text-white placeholder-neutral-600 text-sm focus:outline-none focus:border-blue-500/50"
        @keyup.enter="saveValue"
        @keyup.escape="cancelReplace"
      />
      <span
        v-else
        class="w-full inline-block text-center text-xs text-gray-500 bg-neutral-800 px-3 py-1 rounded-md border border-neutral-700"
        >••••••••</span
      >
      <button
        v-if="replacing"
        type="button"
        :aria-label="visible ? 'Hide key' : 'Show key'"
        class="absolute right-1.5 top-1/2 -translate-y-1/2 p-0.5"
        @click="visible = !visible"
      >
        <Eye v-if="!visible" class="w-3.5 h-3.5 text-gray-400" />
        <EyeOff v-else class="w-3.5 h-3.5 text-gray-400" />
      </button>
    </div>

    <div class="flex justify-end gap-1">
      <template v-if="renaming || replacing">
        <button
          class="p-1.5 hover:bg-neutral-800 rounded-md"
          title="Save"
          :disabled="saving || (renaming ? !label.trim() : !value.trim())"
          @click="renaming ? saveLabel() : saveValue()"
        >
          <Check class="w-3.5 h-3.5 text-green-400" />
        </button>
        <button
          class="p-1.5 hover:bg-neutral-800 rounded-md"
          title="Cancel"
          @click="
            cancelRename();
            cancelReplace();
          "
        >
          <X class="w-3.5 h-3.5 text-gray-400" />
        </button>
      </template>
      <template v-else>
        <button class="p-1.5 hover:bg-neutral-800 rounded-md" title="Replace key" @click="startReplace">
          <Edit2 class="w-3.5 h-3.5 text-gray-400" />
        </button>
        <button class="p-1.5 hover:bg-neutral-800 rounded-md" title="Delete key" @click="emit('delete')">
          <Trash2 class="w-3.5 h-3.5 text-red-400" />
        </button>
      </template>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { Check, Edit2, Eye, EyeOff, Trash2, X } from 'lucide-vue-next';
import type { SecretMetadata } from '@apackdev/sdk/services';

// `select`, `rename` and `replace` resolve whether the change was stored: the row stays open with what was typed until
// it was, and the radio goes back to the stored selection when selecting fails
const props = defineProps<{
  secret: SecretMetadata;
  selectable: boolean;
  select?: () => Promise<boolean>;
  rename: (label: string) => Promise<boolean>;
  replace: (value: string) => Promise<boolean>;
}>();
const emit = defineEmits<{ delete: [] }>();

const renaming = ref(false);
const replacing = ref(false);
const visible = ref(false);
const label = ref('');
const value = ref('');

// Each opened or cancelled edit gets a new token: a save that finishes after its edit was cancelled neither closes nor
// blocks the edit opened since
const renameEdit = ref(0);
const replaceEdit = ref(0);
const savingRename = ref<number | null>(null);
const savingReplace = ref<number | null>(null);
const saving = computed(() => (renaming.value ? savingRename.value === renameEdit.value : savingReplace.value === replaceEdit.value));

async function choose(event: Event) {
  const input = event.target as HTMLInputElement;
  // `:checked` only follows the prop when it changes: a failed select leaves it unchanged, so the input is reset here
  if (!props.select || !(await props.select())) input.checked = props.secret.selected;
}

function startRename() {
  renameEdit.value++;
  label.value = props.secret.label;
  renaming.value = true;
}

function cancelRename() {
  renameEdit.value++;
  renaming.value = false;
}

function startReplace() {
  replaceEdit.value++;
  replacing.value = true;
}

async function saveLabel() {
  const edit = renameEdit.value;
  if (savingRename.value === edit || !label.value.trim()) return;
  savingRename.value = edit;
  try {
    if ((await props.rename(label.value.trim())) && edit === renameEdit.value) renaming.value = false;
  } finally {
    if (savingRename.value === edit) savingRename.value = null;
  }
}

async function saveValue() {
  const edit = replaceEdit.value;
  if (savingReplace.value === edit || !value.value.trim()) return;
  savingReplace.value = edit;
  try {
    if ((await props.replace(value.value.trim())) && edit === replaceEdit.value) cancelReplace();
  } finally {
    if (savingReplace.value === edit) savingReplace.value = null;
  }
}

function cancelReplace() {
  replaceEdit.value++;
  replacing.value = false;
  visible.value = false;
  value.value = '';
}
</script>
