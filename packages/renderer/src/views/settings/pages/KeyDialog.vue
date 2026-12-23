<template>
  <Dialog
    open
    size="sm"
    :title="title"
    :action="action"
    :busy="isStoring"
    :action-disabled="!value.trim() || (name !== undefined && !name.trim())"
    @update:open="emit('close')"
    @submit="submit"
  >
    <div class="flex flex-col gap-4">
      <TextField
        v-model="value"
        label="Key"
        :type="isShown ? 'text' : 'password'"
        :error="problem"
        autocomplete="off"
        spellcheck="false"
        @update:model-value="problem = undefined"
      >
        <template #after>
          <IconButton size="sm" :icon="isShown ? EyeOff : Eye" :label="isShown ? 'Hide key' : 'Show key'" @click="isShown = !isShown" />
        </template>
      </TextField>
      <TextField v-if="name !== undefined" v-model="name" label="Name" :hint="nameHint" />
    </div>
  </Dialog>
</template>

<script setup lang="ts">
import { ref } from 'vue';
import { Eye, EyeOff } from 'lucide-vue-next';
import { errorMessage } from '@apackdev/sdk/utils/pure';
import Dialog from '@apackdev/ui/design/Dialog';
import IconButton from '@apackdev/ui/design/IconButton';
import TextField from '@apackdev/ui/design/TextField';

/** Asks for an API key. What was typed stays until it is stored, so that one that is refused isn't typed again */
const props = defineProps<{
  title: string;
  /** What its button does */
  action: string;
  /** What it is called until the person says otherwise. Left out for one that has its name */
  suggestedName?: string;
  nameHint?: string;
  /** Stores it, throwing why it can't be */
  store: (key: { value: string; name: string }) => Promise<unknown>;
}>();
const emit = defineEmits<{ close: [] }>();

const value = ref('');
const name = ref(props.suggestedName);
const isShown = ref(false);
const isStoring = ref(false);
const problem = ref<string>();

async function submit() {
  isStoring.value = true;
  try {
    await props.store({ value: value.value.trim(), name: (name.value ?? '').trim() });
    emit('close');
  } catch (error) {
    problem.value = errorMessage(error);
  }
  isStoring.value = false;
}
</script>
