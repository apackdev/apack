<template>
  <div class="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-3">
    <PRFields v-model:title="title" v-model:body="body" v-model:base="base" :head="branch ?? ''" :usual-base="baseBranch" />
    <div class="flex flex-wrap gap-1.5">
      <Button
        variant="solid"
        tone="accent"
        size="sm"
        :icon="GitPullRequest"
        :loading="isCreating"
        :disabled="!title.trim()"
        @click="create(false)"
        >Create pull request</Button
      >
      <Button size="sm" :icon="FilePen" :disabled="!title.trim() || isCreating" @click="create(true)">Create draft</Button>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { FilePen, GitPullRequest } from 'lucide-vue-next';
import { within } from '@apackdev/state';
import Button from '@apackdev/ui/design/Button';
import { newDraft, type NewPullRequest } from './drafts.ts';
import PRFields from './PRFields.vue';
import { usePullRequest } from './usePullRequest.ts';

/** A pull request for the branch that is checked out, begun with what its commits suggest */
const { open, branch, send } = usePullRequest();

const written = computed(() => (open.value && within(open.value, 'open.create') ? open.value : undefined));
const suggested = computed(() => written.value?.data.suggested);
const isCreating = computed(() => written.value?.pending.create ?? false);
const baseBranch = computed(() => open.value?.data.baseBranch ?? '');

/** What was typed of it, kept for the branch it is of */
const draft = computed(() => newDraft(open.value?.data.directory ?? '', branch.value ?? ''));
const change = (typed: NewPullRequest) => (draft.value.value = { ...draft.value.value, ...typed });

/** As it was typed, or else as it is suggested. Emptied before anything was, it is still to be filled in */
const fieldOf = (name: 'title' | 'body') =>
  computed({
    get: () => draft.value.value[name] ?? suggested.value?.[name] ?? '',
    set: (text) => change({ [name]: text || (suggested.value ? '' : undefined) }),
  });
const title = fieldOf('title');
const body = fieldOf('body');
const base = computed({
  get: () => draft.value.value.base ?? baseBranch.value,
  set: (name) => change({ base: name }),
});

const create = (isDraft: boolean) =>
  send({ type: 'pr.CREATE', title: title.value, body: body.value, base: base.value, isDraft, branch: branch.value ?? '' });
</script>
