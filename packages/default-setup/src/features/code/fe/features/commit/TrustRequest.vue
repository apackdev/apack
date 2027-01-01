<template>
  <!-- Git was not run for what the repository would have it run, or won't read what another user owns: a person says whether it may -->
  <div
    role="alert"
    class="shrink-0 border-b border-line bg-warning/10 p-3 text-xs text-fg-muted"
    :data-testid="trust ? 'trust-request' : 'ownership-request'"
  >
    <p class="flex items-start gap-1.5 text-sm text-warning">
      <ShieldAlert :size="14" class="mt-0.5 shrink-0" aria-hidden="true" />
      <template v-if="trust">This repository has {{ what }} that make Git run programs, so Git hasn't run here yet.</template>
      <template v-else>This repository belongs to another user, so Git won't use it.</template>
    </p>
    <template v-if="trust">
      <ul class="mt-2 space-y-1">
        <Tooltip v-for="ask in trust.asks.slice(0, LISTED)" :key="`${ask.file} ${nameOf(ask)}`" :text="ask.file">
          <li class="truncate">
            {{ ask.kind }} <code class="text-fg">{{ nameOf(ask) }}</code>
            <template v-if="ask.kind === 'setting'"> = <code class="text-fg">{{ ask.value }}</code></template>
          </li>
        </Tooltip>
        <li v-if="trust.asks.length > LISTED">and {{ trust.asks.length - LISTED }} more</li>
      </ul>
      <p class="mt-2">
        Trust this repository only if you know where it came from. Git can then run these programs here, as it does in a terminal, and an
        agent can run what the files here name for it.
      </p>
    </template>
    <template v-else-if="ownership">
      <Tooltip :text="ownership.directory" repeats>
        <p class="mt-1 truncate font-mono text-fg">{{ ownership.directory }}</p>
      </Tooltip>
      <p class="mt-2">Trusting it adds the folder to safe.directory in your global Git configuration.</p>
    </template>
    <Button
      size="sm"
      class="mt-2"
      :loading="commit && commit.pending.trustRepository + commit.pending.trustOwnership > 0"
      @click="send({ type: trust ? 'commit.TRUST_REPOSITORY' : 'commit.TRUST_OWNERSHIP' })"
      >Trust this repository</Button
    >
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { ShieldAlert } from 'lucide-vue-next';
import type { Read } from '@apackdev/state';
import Button from '@apackdev/ui/design/Button';
import Tooltip from '@apackdev/ui/design/Tooltip';
import type { TrustRequest } from '#features/sourceControl/be/types.ts';
import { useCommit } from './useCommit.ts';

const { trust } = defineProps<{ trust?: Read<TrustRequest>; ownership?: { readonly directory: string } }>();

const { commit, send } = useCommit();

/** The most of what it would run that is listed: the rest is counted */
const LISTED = 8;

const nameOf = (ask: Read<TrustRequest>['asks'][number]) => (ask.kind === 'hook' ? ask.name : ask.key);

const what = computed(() => {
  const kinds = new Set(trust?.asks.map((ask) => ask.kind));
  if (kinds.size === 2) return 'settings and hooks';
  return kinds.has('hook') ? 'hooks' : 'settings';
});
</script>
