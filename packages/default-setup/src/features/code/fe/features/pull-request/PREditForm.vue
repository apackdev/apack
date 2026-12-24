<template>
  <div class="flex flex-col gap-3">
    <PRFields
      v-model:title="edit.title"
      v-model:body="edit.body"
      v-model:base="edit.base"
      :head="pr.headRefName"
      :usual-base="pr.baseRefName"
    />
    <div class="flex gap-1.5">
      <Button variant="solid" tone="accent" size="sm" :loading="selected?.pending.update" @click="save">Save</Button>
      <Button size="sm" :disabled="selected?.pending.update" @click="emit('cancel')">Cancel</Button>
    </div>
  </div>
</template>

<script setup lang="ts">
import type { Read } from '@apackdev/state';
import Button from '@apackdev/ui/design/Button';
import type { GhPullRequest } from '#features/pullRequests/be/types.ts';
import type { PullRequestEdit } from './drafts.ts';
import PRFields from './PRFields.vue';
import { usePullRequest } from './usePullRequest.ts';

/** What is changed of a pull request. It is over once GitHub has taken it, which the state sees to */
const edit = defineModel<PullRequestEdit>({ required: true });
defineProps<{ pr: Read<GhPullRequest> }>();
const emit = defineEmits<{ cancel: [] }>();

const { selected, send } = usePullRequest();

/** As it is now: what is typed while GitHub is told of it is still there after */
const save = () => send({ type: 'pr.SAVE_EDIT', edit: { ...edit.value } });
</script>
