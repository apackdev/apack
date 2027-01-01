<template>
  <div class="flex min-w-0 flex-col gap-1 text-xs">
    <!-- It is there before it has anything to say, so that a screen reader says what comes into it -->
    <div role="status" class="flex min-w-0 items-start gap-1.5 text-fg-muted">
      <template v-if="said">
        <Spinner v-if="said.mark === 'busy'" size="sm" class="mt-0.5" />
        <component v-else :is="MARKS[said.mark].icon" :size="14" class="mt-px" :class="MARKS[said.mark].class" aria-hidden="true" />
        <p class="min-w-0 break-words">{{ said.words }}</p>
      </template>
    </div>
    <p v-if="found" class="flex min-w-0 items-center gap-1 text-fg-subtle">
      <span class="shrink-0">Program:</span> <PathText :path="found.program" />
    </p>
    <p v-if="command" class="flex min-w-0 items-center gap-1 text-fg-subtle">
      <span class="shrink-0">{{ command.lead }}</span>
      <code class="ml-1 truncate rounded bg-sunken px-1.5 py-0.5 font-mono text-fg-muted">{{ command.text }}</code>
      <CopyButton :text="command.text" :label="command.copy" />
    </p>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { CircleAlert, CircleCheck, CircleX } from 'lucide-vue-next';
import CopyButton from '@apackdev/ui/design/CopyButton';
import Spinner from '@apackdev/ui/design/Spinner';
import type { AgentInfo } from '#features/agents/be/views.ts';
import PathText from '../blocks/display/PathText.vue';
import type { AgentCheck } from './agent-checks.ts';

/** Whether an agent can be talked to, and what is typed in a terminal where it can not */
const { agent, check } = defineProps<{
  agent: AgentInfo;
  /** What came of looking for it; absent while nobody has */
  check?: AgentCheck | 'checking';
}>();

const MARKS = {
  good: { icon: CircleCheck, class: 'shrink-0 text-success' },
  half: { icon: CircleAlert, class: 'shrink-0 text-warning' },
  bad: { icon: CircleX, class: 'shrink-0 text-danger' },
};

const found = computed(() => (typeof check === 'object' && check.isThere ? check : undefined));

const said = computed((): { mark: keyof typeof MARKS | 'busy'; words: string } | undefined => {
  if (!check) return undefined;
  if (check === 'checking') return { mark: 'busy', words: `Checking ${agent.name}…` };
  if (!check.isThere) return { mark: 'bad', words: check.why };
  const { account, problem, outdated } = check;
  if (outdated) return { mark: 'bad', words: outdated.what };
  if (account) return { mark: 'good', words: `Signed in: ${account}` };
  return { mark: 'half', words: problem ? `Couldn't tell who is signed in: ${problem}` : 'Not signed in' };
});

/** What is typed in a terminal next */
const command = computed(() => {
  if (check === 'checking') return undefined;
  if (!found.value) return { lead: 'To install it, run:', text: agent.install, copy: `Copy the command to install ${agent.name}` };
  const { account, problem, outdated } = found.value;
  if (outdated) return { lead: 'To update it, run:', text: outdated.update, copy: `Copy the command to update ${agent.name}` };
  if (account || problem) return undefined;
  return { lead: 'To sign in, run:', text: agent.signIn, copy: `Copy the command to sign in to ${agent.name}` };
});
</script>
