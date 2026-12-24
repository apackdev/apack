<template>
  <div class="flex flex-col items-center">
    <AddStep :place="{ list, index: 0 }" :is-last="isLast && steps.length === 0" />
    <template v-for="(step, index) in steps" :key="step.id">
      <FlowCard :step="step" />
      <template v-if="step.type === 'branch' && listsOf(step).length > 0">
        <span class="h-4 w-px bg-line-strong" aria-hidden="true" />
        <div class="flex items-stretch">
          <section
            v-for="(lane, at) in listsOf(step)"
            :key="at"
            :aria-label="listName(step, lane.list)"
            class="relative flex flex-col items-center px-3"
          >
            <!-- What parts them, and what brings them together again: half of it for the first and the last -->
            <template v-if="listsOf(step).length > 1">
              <span
                v-for="end in ENDS"
                :key="end"
                class="absolute h-px bg-line-strong"
                :class="[end, across(step, at)]"
                aria-hidden="true"
              />
            </template>
            <span class="h-4 w-px bg-line-strong" aria-hidden="true" />
            <!-- The card of the step does the same for the keys -->
            <RowButton tabindex="-1" class="w-60 px-2 text-center" @click="choose(step.id)">
              <span class="font-medium text-fg-muted">{{ listName(step, lane.list) }}</span>
              <span class="block truncate text-xs text-fg-subtle">{{ whenOf(step, at) }}</span>
            </RowButton>
            <StepList :list="lane.list" :steps="lane.steps" />
            <span class="w-px flex-1 bg-line-strong" aria-hidden="true" />
          </section>
        </div>
      </template>
      <AddStep :place="{ list, index: index + 1 }" :is-last="isLast && index === steps.length - 1" />
    </template>
  </div>
</template>

<script setup lang="ts">
import type { BranchStep, FlowStep } from '@apackdev/sdk/define';
import RowButton from '@apackdev/ui/design/RowButton';
import { listName } from '../../model/cards.ts';
import { conditionInWords } from '../../model/comparisons.ts';
import { listsOf, type StepList } from '../../model/document.ts';
import AddStep from './AddStep.vue';
import FlowCard from './FlowCard.vue';
import { useEditor } from './use-editor.ts';

/** Steps one under another, with the branches of one side by side and each a list of its own */
defineProps<{
  list: StepList;
  steps: FlowStep[];
  /** Nothing comes after them */
  isLast?: boolean;
}>();

const { choose } = useEditor();

const ENDS = ['top-0', 'bottom-0'];
const across = (step: FlowStep, at: number) =>
  at === 0 ? 'left-1/2 right-0' : at === listsOf(step).length - 1 ? 'left-0 right-1/2' : 'inset-x-0';

/** When a branch is taken, or that it is what is left */
const whenOf = ({ branches }: BranchStep, at: number) =>
  branches[at] ? conditionInWords(branches[at].when) : 'when no other branch is taken';
</script>
