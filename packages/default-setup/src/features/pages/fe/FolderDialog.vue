<template>
  <Dialog
    :open="question !== undefined"
    :title="question?.title ?? ''"
    :description="question?.text"
    :action="question?.action"
    :busy="isRunning"
    :action-disabled="!directory.trim()"
    :dismissible="!isRunning"
    @update:open="close"
    @submit="submit"
  >
    <TextField
      v-model="directory"
      label="Folder"
      placeholder="~/Documents/notes"
      autocomplete="off"
      spellcheck="false"
      :error="problem"
      :disabled="isRunning || result !== undefined"
      @input="problem = undefined"
    >
      <template v-if="selectDirectory" #after>
        <IconButton
          :icon="FolderOpen"
          label="Choose folder…"
          size="sm"
          class="mr-0.5"
          :disabled="isRunning || result !== undefined"
          @click="browse"
        />
      </template>
    </TextField>
    <TransferEnd :result="result" />
    <template v-if="result" #footer>
      <Button ref="done" variant="solid" tone="accent" @click="close">Done</Button>
    </template>
  </Dialog>
</template>

<script setup lang="ts">
import { nextTick, onBeforeUnmount, ref, shallowRef, useTemplateRef, watch } from 'vue';
import { FolderOpen } from 'lucide-vue-next';
import { notify } from '@apackdev/sdk/fe';
import TransferEnd, { type TransferResult } from '@apackdev/ui/components/TransferEnd';
import Button from '@apackdev/ui/design/Button';
import Dialog from '@apackdev/ui/design/Dialog';
import IconButton from '@apackdev/ui/design/IconButton';
import TextField from '@apackdev/ui/design/TextField';
import { usePages, type FolderQuestion } from './pages.ts';

const { question } = usePages();

const directory = ref('');
/** Why nothing was done, which another folder may change */
const problem = ref<string>();
const isRunning = ref(false);
const result = shallowRef<Exclude<TransferResult, { failed: string }>>();
const done = useTemplateRef<InstanceType<typeof Button>>('done');
watch(question, () => {
  directory.value = '';
  problem.value = result.value = undefined;
});

const selectDirectory = window.electronAPI?.fileUtils.selectDirectory;
async function browse() {
  const chosen = await selectDirectory?.();
  if (chosen) directory.value = chosen;
}

async function submit() {
  const asked = question.value;
  if (!asked || isRunning.value) return;
  isRunning.value = true;
  const ended = await asked.run(directory.value);
  isRunning.value = false;
  if (isGone) return sayAfterwards(asked, ended);
  if (!ended) return close();
  if ('failed' in ended) return void (problem.value = ended.failed);
  result.value = ended;
  // The button that was pressed is gone, and the keys with it
  await nextTick();
  done.value?.$el.focus();
}

let isGone = false;
onBeforeUnmount(() => {
  isGone = true;
});
function sayAfterwards({ title }: FolderQuestion, ended: TransferResult | undefined) {
  if (!ended) return;
  if ('failed' in ended) notify({ kind: 'error', title: `Couldn't ${title[0].toLowerCase()}${title.slice(1)}`, text: ended.failed });
  else notify({ kind: ended.problems?.length ? 'warning' : 'success', title: ended.done, text: ended.path });
}

function close() {
  question.value = undefined;
}
</script>
