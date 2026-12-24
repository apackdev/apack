<template>
  <Dialog
    role="alertdialog"
    :open="closing !== null"
    title="Save changes before closing?"
    :description="description"
    @update:open="send({ type: 'CANCEL_CLOSING' })"
  >
    <p v-if="closing?.failure" role="alert" class="text-sm text-danger">{{ closing.failure }}</p>
    <template #footer>
      <Button variant="ghost" @click="send({ type: 'CANCEL_CLOSING' })">Cancel</Button>
      <Button tone="danger" :disabled="isSaving" @click="send({ type: 'DISCARD_CLOSING' })">Don't save</Button>
      <Button variant="solid" tone="accent" autofocus :loading="isSaving" @click="send({ type: 'SAVE_CLOSING' })">
        {{ isSaving ? 'Saving…' : 'Save' }}
      </Button>
    </template>
  </Dialog>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import Button from '@apackdev/ui/design/Button';
import Dialog from '@apackdev/ui/design/Dialog';
import { useState } from '#generated/fe.ts';
import { nameOf } from '../tabs/tabs.ts';

const { state: code, send } = useState('code');

/** A close that would drop text nobody saved, which waits to be told what becomes of it */
const closing = computed(() => code.value.data.closing);
const isSaving = computed(() => (closing.value?.saving.length ?? 0) > 0);
const description = computed(() => {
  const names = code.value.data.tabs.tabs.filter((tab) => tab.isUnsaved && closing.value?.ids.includes(tab.id)).map(nameOf);
  return names.length === 1
    ? `"${names[0]}" has changes that are not saved. They are lost if you don't save them.`
    : `${names.length} tabs have changes that are not saved: ${names.join(', ')}. They are lost if you don't save them.`;
});
</script>
