<template>
  <Section :title="`Linked threads (${links.length})`" frame="none">
    <template #actions>
      <Button variant="ghost" size="sm" :icon="Link2" :aria-expanded="isLinking" @click="isLinking = !isLinking">Link thread</Button>
      <Button v-if="of" variant="ghost" size="sm" :icon="Plus" @click="send({ type: 'SHOW_CREATE_FORM_AS_CHILD', parentThreadId: of })">
        Create child
      </Button>
    </template>
    <div v-if="isLinking" class="flex items-center gap-2">
      <Select v-model="relation" label="Relation" hide-label size="sm" class="w-32" :options="RELATIONS" />
      <Picker label="Thread to link" :options="offered" @pick="add">
        <Button size="sm" :icon="Search">Choose a thread</Button>
      </Picker>
    </div>
    <p v-if="refusal" role="alert" class="text-sm text-danger">{{ refusal }}</p>
    <ThreadList
      v-if="items.length > 0"
      v-model:expanded="expanded"
      label="Linked threads"
      opens="details"
      nests
      :items="items"
      :out="{ label: 'Remove the link', run: takeOut }"
      @chat="(threadId) => send({ type: 'OPEN_THREAD_CHAT', threadId })"
    />
  </Section>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { Link2, Plus, Search } from 'lucide-vue-next';
import Button from '@apackdev/ui/design/Button';
import Picker from '@apackdev/ui/design/Picker';
import Section from '@apackdev/ui/design/Section';
import Select from '@apackdev/ui/design/Select';
import type { ThreadLink } from '#features/threads/be/commands.ts';
import type { ThreadRow } from '#features/threads/be/thread-list.ts';
import { useView } from '#generated/fe.ts';
import { useState } from '#generated/state-fe.ts';
import ThreadList from '../../components/ThreadList.vue';
import { nameOf } from '../../thread-actions.ts';

/** The threads a thread is linked with, by what each is to it */
const props = defineProps<{
  links: readonly ThreadLink[];
  /** The id of the thread, once there is one */
  of?: string;
  /** Why the last change of the links didn't happen */
  refusal?: string;
}>();
const emit = defineEmits<{ /** All of them, as they are to be */ change: [links: ThreadLink[]] }>();

/** In the order they are listed: `label` is what the other thread is to this one, `branch` what several are listed under */
const RELATIONS = [
  { value: 'blocked by', label: 'Blocked by', branch: 'Blocked by' },
  { value: 'blocks', label: 'Blocks', branch: 'Blocks' },
  { value: 'parent_of', label: 'Child', branch: 'Children' },
  { value: 'duplicates', label: 'Duplicate of', branch: 'Duplicate of' },
] as const satisfies readonly { value: ThreadLink['relation']; label: string; branch: string }[];

const { send } = useState('threads');

const linked = useView('threads', 'threads', () => ({ filter: { ids: props.links.map(({ id }) => id) } }), { keepPrevious: true });
const items = computed(() =>
  RELATIONS.map(({ value, branch }) => ({
    id: value,
    name: branch,
    items: props.links.flatMap((link) => (link.relation === value ? (linked.data?.threads.find(({ id }) => id === link.id) ?? []) : [])),
  })).filter((relation) => relation.items.length > 0),
);
const expanded = ref<string[]>(RELATIONS.map(({ value }) => value));

const isLinking = ref(false);
const relation = ref<ThreadLink['relation']>('parent_of');
const all = useView('threads', 'threads', () => (isLinking.value ? { filter: { archived: false }, order: 'used' } : null));
const offered = computed(() =>
  (all.data?.threads ?? [])
    .filter(({ id }) => id !== props.of && props.links.every((link) => link.id !== id))
    .map((thread) => ({ value: thread.id, label: nameOf(thread), description: thread.shortCode })),
);

const add = (id: ThreadLink['id']) => emit('change', [...props.links, { relation: relation.value, id }]);
const takeOut = (thread: ThreadRow, from: string | undefined) =>
  emit(
    'change',
    props.links.filter((link) => link.id !== thread.id || link.relation !== from),
  );
</script>
