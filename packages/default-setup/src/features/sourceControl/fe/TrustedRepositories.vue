<template>
  <div class="flex min-w-0 flex-col gap-2">
    <p class="max-w-prose text-xs text-fg-subtle">
      Git runs the programs that the configuration and hooks of these name. In one you remove, it asks again before it runs any.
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
  if (!forgotten.ok) notify({ kind: 'error', title: 'It is trusted still', text: forgotten.failure.message });
}
</script>
