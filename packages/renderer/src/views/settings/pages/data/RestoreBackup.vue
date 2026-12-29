<template>
  <Section title="Restore a backup" help="Replaces the data in apack with the data in a backup.">
    <form class="flex min-w-0 flex-col gap-4" @submit.prevent="found && emit('restore', folder, found)">
      <FolderField v-model="folder" label="Restore from" :error="problem" @choose="lookNow" />
      <dl v-if="found" class="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
        <template v-for="[term, said] in aboutBackup(found)" :key="term">
          <dt class="text-fg-subtle">{{ term }}</dt>
          <dd class="min-w-0 text-fg">{{ said }}</dd>
        </template>
      </dl>
      <div class="min-w-0">
        <Button
          type="submit"
          tone="danger"
          :icon="Upload"
          :loading="doing === 'restore'"
          :disabled="!found || (!!doing && doing !== 'restore')"
        >
          Restore…
        </Button>
        <TransferEnd
          :result="resultOf(end, (restored) => ({ done: WORDS.restore.done, details: aboutRestored(restored) }))"
          :failed="WORDS.restore.failed"
          :at="end?.at"
        />
      </div>
    </form>
  </Section>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { Upload } from 'lucide-vue-next';
import { HOST, type DataEnd, type SettingsFeature } from '@apackdev/host/fe';
import { useFeature } from '@apackdev/sdk/fe';
import type { BackupSummary, RestoredBackup } from '@apackdev/sdk/services';
import TransferEnd from '@apackdev/ui/components/TransferEnd';
import { useDebounce } from '@apackdev/ui/composables/useDebounce';
import Button from '@apackdev/ui/design/Button';
import Section from '@apackdev/ui/design/Section';
import FolderField from './FolderField.vue';
import { useFolder } from './folder.ts';
import { aboutBackup, aboutRestored, resultOf, WORDS, type Job } from './words.ts';

const props = defineProps<{
  doing: Job | undefined;
  /** How the last one ended */
  end: DataEnd<RestoredBackup> | undefined;
  /** When a backup was made last, which may be in the folder that is looked into */
  madeAt: number | undefined;
}>();
const emit = defineEmits<{ restore: [from: string, backup: BackupSummary] }>();

const folder = useFolder('restore-folder');
/** The folder that is looked into: the one in the field, once the person has stopped typing */
const looked = ref(folder.value);
const lookNow = () => (looked.value = folder.value);
watch(folder, useDebounce(lookNow, 300).debounced, { flush: 'sync' });

const backup = useFeature<SettingsFeature>(HOST.settings).view.backup(() => looked.value.trim() && { folder: looked.value });

/** Nothing of another folder than the one in the field is said, or restored */
const isLookedInto = computed(() => looked.value === folder.value);
const seen = computed(() => (isLookedInto.value && backup.data) || undefined);
const found = computed(() => (seen.value && 'found' in seen.value ? seen.value.found : undefined));
const problem = computed(() => {
  if (isLookedInto.value && backup.status === 'error') return backup.error;
  return seen.value && 'problem' in seen.value ? seen.value.problem : undefined;
});
watch(
  () => props.madeAt,
  () => problem.value && backup.refresh(),
);
</script>
