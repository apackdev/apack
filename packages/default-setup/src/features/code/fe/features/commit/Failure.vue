<template>
  <TrustRequest v-if="failure?.trust || failure?.ownership" :trust="failure.trust" :ownership="failure.ownership" />
  <div v-else-if="failure" role="alert" class="shrink-0 border-b border-line bg-danger/10 p-3" data-testid="git-failure">
    <div class="flex items-start gap-2">
      <div
        ref="said"
        class="min-w-0 flex-1 whitespace-pre-wrap break-words text-sm text-danger"
        :class="!isWhole && 'max-h-[6lh] overflow-hidden'"
        >{{ failure.message
        }}<pre
          v-if="failure.hook?.output"
          class="mt-1.5 whitespace-pre-wrap break-words rounded bg-sunken p-2 font-mono text-xs text-fg"
          data-testid="hook-output"
          >{{ failure.hook.output }}</pre>
      </div>
      <IconButton :icon="X" label="Dismiss" size="sm" @click="send({ type: 'commit.DISMISS_ERROR' })" />
    </div>
    <Button v-if="isLong" variant="link" tone="danger" class="mt-1 text-xs" @click="isWhole = !isWhole">
      {{ isWhole ? 'Show less' : 'Show more' }}
    </Button>
    <SignInHelp v-if="failure.signIn" class="mt-2" :help="failure.signIn" :during="failure.during" />
    <!-- A checkout found no branch of the name: making one is offered, never done unasked -->
    <Button
      v-if="failure.missingBranch"
      size="sm"
      class="mt-2"
      data-testid="create-missing-branch"
      @click="sendRemotes({ type: 'CREATE_BRANCH', branch: failure.missingBranch })"
      >Create branch {{ failure.missingBranch }}</Button
    >
    <Button v-if="isGitMissing" size="sm" class="mt-2" @click="openGitSettings">Open settings</Button>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, ref, useTemplateRef, watch } from 'vue';
import { X } from 'lucide-vue-next';
import { openSettings } from '@apackdev/sdk/fe';
import Button from '@apackdev/ui/design/Button';
import IconButton from '@apackdev/ui/design/IconButton';
import { useState } from '#generated/fe.ts';
import { ref as featureRef } from '#generated/ref.ts';
import SignInHelp from './SignInHelp.vue';
import TrustRequest from './TrustRequest.vue';
import { useCommit } from './useCommit.ts';

/** Why git did not do what was asked of it last, and what can be done about it */
const { commit, send, part } = useCommit();
const { send: sendRemotes } = useState(() => part('remotes'));

const failure = computed(() => commit.value?.data.failure ?? undefined);
/** There is no git to run, or none that can be: which one it is, a person says in Settings */
const isGitMissing = computed(() => ['git-not-found', 'developer-tools-missing', 'git-too-old'].includes(failure.value?.code ?? ''));
const openGitSettings = () => openSettings({ kind: 'feature', featureRef: featureRef('sourceControl') });

const said = useTemplateRef<HTMLElement>('said');
/** Whether more was said than is drawn at first, and whether that is drawn too */
const isLong = ref(false);
const isWhole = ref(false);
watch(
  failure,
  async () => {
    isWhole.value = false;
    await nextTick();
    isLong.value = said.value !== null && said.value.scrollHeight > said.value.clientHeight;
  },
  { immediate: true },
);
</script>
