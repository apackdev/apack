<template>
  <div class="flex min-w-0 flex-col gap-2">
    <ActionRow :label="said.label" :help="said.help">
      <Button :loading="isChecking" @click="check">Check again</Button>
    </ActionRow>
    <p v-if="said.problem" role="alert" class="break-words text-xs text-danger">{{ said.problem }}</p>
    <p v-if="found && 'problem' in found" class="flex min-w-0 flex-wrap items-center gap-x-1 text-xs text-fg-subtle">
      Install it from
      <Button variant="link" tone="accent" @click="openLink('https://git-scm.com/downloads')">git-scm.com</Button>
      <template v-if="found.install">
        or in a terminal:
        <code class="ml-1 truncate rounded bg-sunken px-1.5 py-0.5 font-mono text-fg-muted">{{ found.install }}</code>
        <CopyButton :text="found.install" label="Copy what installs Git" />
      </template>
    </p>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, shallowRef, watch } from 'vue';
import { openLink } from '@apackdev/sdk/fe';
import ActionRow from '@apackdev/ui/design/ActionRow';
import Button from '@apackdev/ui/design/Button';
import CopyButton from '@apackdev/ui/design/CopyButton';
import { useFeature } from '#generated/fe.ts';
import type { GitInUse } from '../be/commands/program.ts';

/** Which git the repositories are worked with, or why there is none that can be */
const { run, settings } = useFeature('sourceControl');

/** What came of the last look for it, and why there was no answer to it */
const found = shallowRef<GitInUse>();
const failure = ref<string>();
const isChecking = ref(false);
let looks = 0;

async function check() {
  const look = ++looks;
  isChecking.value = true;
  const outcome = await run.checkGit();
  // The path was changed meanwhile, and that one is being looked for
  if (look !== looks) return;
  isChecking.value = false;
  found.value = outcome.ok ? outcome.value : undefined;
  failure.value = outcome.ok ? undefined : outcome.failure.message;
}
watch(() => settings.gitPath, check, { immediate: true });

const said = computed((): { label: string; help?: string; problem?: string } => {
  if (failure.value) return { label: 'Git could not be looked for', problem: failure.value };
  if (!found.value) return { label: 'Looking for Git…' };
  if ('problem' in found.value) return { label: 'No Git to work with', problem: found.value.problem };
  const { program, version } = found.value;
  return { label: `Git ${version}`, help: program === 'git' ? 'The one that a terminal finds.' : program };
});
</script>
