<template>
  <Section
    title="Back up"
    help="Copies what the app keeps into a new folder: what you made, your settings, and your pictures and files. Your API keys and the packs you installed are not in it."
  >
    <form class="flex min-w-0 flex-col gap-4" @submit.prevent="emit('backUp')">
      <FolderField
        ref="folderField"
        v-model="folder"
        label="Back up to"
        :error="refusal?.field === 'folder' ? refusal.message : undefined"
      />
      <TextField
        ref="nameField"
        v-model="name"
        label="Name"
        hint="What its folder is called. Without one it is called by the time."
        :error="refusal?.field === 'name' ? refusal.message : undefined"
      />
      <Checkbox v-model="withRunHistory" label="With the history of flow runs" />
      <div class="min-w-0">
        <Button type="submit" :icon="Download" :loading="doing === 'backup'" :disabled="!folder.trim() || (!!doing && doing !== 'backup')">
          Back up
        </Button>
        <TransferEnd :result="resultOf(end, (path) => ({ done: WORDS.backup.done, path }))" :failed="WORDS.backup.failed" :at="end?.at" />
      </div>
    </form>
  </Section>
</template>

<script lang="ts">
/** What is wrong with a field, as the app says it */
export interface Refusal {
  field: 'folder' | 'name';
  message: string;
}
</script>

<script setup lang="ts">
import { useTemplateRef, watch } from 'vue';
import { Download } from 'lucide-vue-next';
import type { DataEnd } from '@apackdev/host/fe';
import TransferEnd from '@apackdev/ui/components/TransferEnd';
import Button from '@apackdev/ui/design/Button';
import Checkbox from '@apackdev/ui/design/Checkbox';
import Section from '@apackdev/ui/design/Section';
import TextField from '@apackdev/ui/design/TextField';
import FolderField from './FolderField.vue';
import { resultOf, WORDS, type Job } from './words';

const props = defineProps<{
  doing: Job | undefined;
  /** How the last one ended */
  end: DataEnd<string> | undefined;
  refusal: Refusal | undefined;
}>();
const emit = defineEmits<{ backUp: [] }>();

const folder = defineModel<string>('folder', { required: true });
const name = defineModel<string>('name', { required: true });
const withRunHistory = defineModel<boolean>('withRunHistory', { required: true });

// A backup that a question further down offered leaves the person there, out of sight of what is to be put right
const fields = { folder: useTemplateRef('folderField'), name: useTemplateRef('nameField') };
watch(
  () => props.refusal,
  (refusal) => refusal && fields[refusal.field].value?.focus(),
  { flush: 'post' },
);
</script>
