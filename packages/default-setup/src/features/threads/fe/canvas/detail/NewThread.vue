<template>
  <ThreadEditor
    v-if="form.fields"
    ref="editor"
    v-model:topic="form.fields.topic"
    v-model:status="form.fields.status"
    v-model:instructions="form.fields.instructions"
    v-model:tags="form.fields.tags"
    is-new
    :back-label="parent ? 'Back to the thread' : 'All threads'"
    :images-of="imagesOf"
    :failure="form.failure?.message"
    @back="leave"
  >
    <template #actions>
      <Button variant="ghost" size="sm" @click="cancel">Cancel</Button>
      <Button variant="solid" tone="accent" size="sm" :loading="form.saving" @click="make">Create</Button>
    </template>
    <LinkedThreads :links="form.fields.linkedThreads" @change="(links) => form.fields && (form.fields.linkedThreads = links)" />
  </ThreadEditor>
</template>

<script setup lang="ts">
import { useTemplateRef } from 'vue';
import { useDraft } from '@apackdev/sdk/fe';
import Button from '@apackdev/ui/design/Button';
import type { ThreadLink } from '#features/threads/be/commands.ts';
import type { ThreadRow } from '#features/threads/be/thread-list.ts';
import { useSettings } from '#generated/settings-fe.ts';
import { useState } from '#generated/state-fe.ts';
import { useListFilter } from '../../composables/useListFilter.ts';
import { create } from '../../thread-actions.ts';
import LinkedThreads from './LinkedThreads.vue';
import ThreadEditor from './ThreadEditor.vue';

/** The form of a new thread */
const props = defineProps<{ /** The id of the thread it is to stand under */ parent: ThreadRow['id'] | undefined }>();

const { send } = useState('threads');
const { value: settings } = useSettings('threads');
const { select } = useListFilter();
const imagesOf = crypto.randomUUID();

const form = useDraft(() => ({
  // What was begun for a child of one thread isn't what another's starts with
  id: props.parent,
  topic: '',
  status: settings.value?.statuses[0]?.label ?? '',
  instructions: '',
  tags: [] as string[],
  linkedThreads: [] as ThreadLink[],
}));

const editor = useTemplateRef('editor');
async function make() {
  if (!form.fields?.topic.trim()) return editor.value?.focus();
  const made = await form.save((_changes, { id: parent, ...thread }) => create({ ...thread, ...(parent && { parent }) }));
  if (!made.ok) return;
  select([made.value]);
  leave();
}

/** Back to where it was begun: the page of the thread it is to stand under, or the list */
const leave = () => send(props.parent ? { type: 'SELECT_THREAD', id: props.parent } : { type: 'VIEW_LIST' });

function cancel() {
  form.reset();
  leave();
}
</script>
