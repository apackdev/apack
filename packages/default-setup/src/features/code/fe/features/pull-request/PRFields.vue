<template>
  <TextField v-model="title" label="Title" />
  <div class="flex flex-col gap-1">
    <span class="text-sm font-medium text-fg" aria-hidden="true">Description</span>
    <PRTextField v-model="body" label="Description" placeholder="Describe your changes…" class="max-h-80" />
  </div>
  <Select v-model="base" label="Merge into" :hint="`From ${head || 'the current branch'}`" :options="branches" searchable />
</template>

<script setup lang="ts">
import { computed } from 'vue';
import Select from '@apackdev/ui/design/Select';
import TextField from '@apackdev/ui/design/TextField';
import { useState } from '#generated/fe.ts';
import PRTextField from './PRTextField.vue';

/** What a person says of a pull request, one there is or one to be made */
const title = defineModel<string>('title', { required: true });
const body = defineModel<string>('body', { required: true });
const base = defineModel<string>('base', { required: true });
const { head, usualBase } = defineProps<{
  head: string;
  /** The branch it is merged into unless another is chosen, which may be none of those here */
  usualBase: string;
}>();

const { child } = useState('code');
const { child: ofCommit } = useState(() => child('commit'));
const { state: remotes, send } = useState(() => ofCommit('remotes'));
// One made elsewhere is among them by the time they are looked at
send({ type: 'READ' });

/** What was fetched of a pull request to compare it, which git lists beside the branches */
const PULL_REQUEST = /^(?:remotes\/[^/]+\/)?pull\/\d+$/;
const branches = computed(() => {
  const there = (remotes.value?.data.branches ?? []).filter((name) => !PULL_REQUEST.test(name));
  return [...new Set([usualBase, ...there])].filter(Boolean).map((name) => ({ value: name, label: name }));
});
</script>
