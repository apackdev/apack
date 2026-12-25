<template>
  <div class="flex min-w-0 flex-col gap-2">
    <p class="max-w-prose text-xs text-fg-subtle">
      Git can run the programs that these repositories' settings and hooks name. If you remove one, apack asks again before Git runs there.
    </p>
    <LoadState inset :of="trusted" what="the trusted repositories" />
    <NamesToRemove v-if="trusted.data" label="Trusted repositories" :names="trusted.data" @remove="forget" />
  </div>
</template>

<script setup lang="ts">
import { notify } from '@apackdev/sdk/fe';
import LoadState from '@apackdev/ui/design/LoadState';
import NamesToRemove from '@apackdev/ui/design/NamesToRemove';
import { useFeature } from '#generated/fe.ts';

/** The repositories that Code asked about, and was told to trust */
const { view, run } = useFeature('sourceControl');
const trusted = view.trustedRepositories();

async function forget(repository: string) {
  const forgotten = await run.forgetTrust({ repository });
  if (!forgotten.ok) notify({ kind: 'error', title: "Couldn't remove the repository", text: forgotten.failure.message });
}
</script>
