<template>
  <Popover v-if="hindrance && !isMerging" label="Why it can't be merged" side="top" content-class="w-72 gap-2 p-3 text-xs">
    <template #trigger>
      <Button size="sm" :tone="hindrance.tone" :icon="ICONS[hindrance.tone]" :title="hindrance.reason" :aria-label="hindrance.reason"
        >Merge</Button
      >
    </template>
    <div class="flex items-start gap-2">
      <component
        :is="ICONS[hindrance.tone]"
        :size="14"
        class="mt-0.5 shrink-0"
        :class="{ neutral: 'text-fg-subtle', warning: 'text-warning', danger: 'text-danger' }[hindrance.tone]"
        aria-hidden="true"
      />
      <div class="min-w-0 space-y-0.5">
        <p class="font-medium text-fg">{{ hindrance.title }}</p>
        <p class="break-words text-fg-muted">{{ hindrance.text }}</p>
      </div>
    </div>
    <ul v-if="hindrance.checks.length > 0" class="space-y-1 border-t border-line pt-2" aria-label="Checks">
      <li v-for="({ name, standing }, index) in hindrance.checks.slice(0, CHECKS_SHOWN)" :key="index" class="flex gap-2">
        <span class="min-w-0 flex-1 truncate text-fg-muted">{{ name }}</span>
        <span class="shrink-0 text-fg-subtle">{{ standing }}</span>
      </li>
      <li v-if="hindrance.checks.length > CHECKS_SHOWN" class="text-fg-subtle">+{{ hindrance.checks.length - CHECKS_SHOWN }} more</li>
    </ul>
    <div class="border-t border-line pt-2"><PRBranches :head="pr.headRefName" :base="pr.baseRefName" /></div>
  </Popover>
  <div v-else class="flex shrink-0 gap-px">
    <Button
      variant="solid"
      tone="success"
      size="sm"
      :icon="GitMerge"
      :loading="isMerging"
      :title="isMerging ? 'GitHub is merging this pull request' : 'Nothing is blocking the merge'"
      @click="send({ type: 'pr.MERGE', method })"
      >{{ WAYS[method].name }}</Button
    >
    <Menu :items="ways" side="top" :disabled="isMerging">
      <IconButton :icon="ChevronDown" label="Merge method" size="sm" />
    </Menu>
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { Ban, ChevronDown, Clock, GitMerge, TriangleAlert } from 'lucide-vue-next';
import type { Read } from '@apackdev/state';
import Button from '@apackdev/ui/design/Button';
import IconButton from '@apackdev/ui/design/IconButton';
import Menu, { type MenuItem } from '@apackdev/ui/design/Menu';
import Popover from '@apackdev/ui/design/Popover';
import type { GhPullRequest } from '#features/pullRequests/be/types.ts';
import { hindranceOf } from './mergeability.ts';
import PRBranches from './PRBranches.vue';
import type { MergeMethod } from './state.ts';
import { usePullRequest } from './usePullRequest.ts';

/** Merges a pull request, in one of the ways there are, or says what stands in the way of that */
const { pr } = defineProps<{ pr: Read<GhPullRequest> }>();

const { selected, send } = usePullRequest();

const ICONS = { neutral: Ban, warning: Clock, danger: TriangleAlert };
const CHECKS_SHOWN = 5;

const hindrance = computed(() => hindranceOf(pr));
const isMerging = computed(() => selected.value?.pending.merge ?? false);

const WAYS: Record<MergeMethod, { name: string; label: string }> = {
  merge: { name: 'Merge', label: 'Create a merge commit' },
  squash: { name: 'Squash', label: 'Squash and merge' },
  rebase: { name: 'Rebase', label: 'Rebase and merge' },
};
const method = ref<MergeMethod>('merge');
const ways = computed(() =>
  (Object.keys(WAYS) as MergeMethod[]).map((way): MenuItem => ({
    label: WAYS[way].label,
    checked: way === method.value,
    run: () => (method.value = way),
  })),
);
</script>
