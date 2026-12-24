<template>
  <!-- What can be done about a remote that asked for a sign-in git does not have -->
  <div class="text-xs text-fg-muted" data-testid="sign-in-help">
    <template v-if="help.kind === 'github'">
      <template v-if="github?.data.account">
        <p>
          GitHub refused apack's sign-in as {{ github.data.account.login }} for this repository: it may need access the sign-in lacks, or an
          organization's single sign-on. Sign out and in again in Settings → Code, then try again.
        </p>
        <Button size="sm" class="mt-1.5" data-testid="sign-in-try-again" :loading="remotes?.pending.signIn" @click="setUp"
          >Try again</Button
        >
      </template>
      <template v-else>
        <p class="mb-1.5">
          Git has no sign-in for {{ help.host }}. Signing in to GitHub gives it one, for apack's git alone: your git settings stay as they
          are.
        </p>
        <GitHubAccount />
      </template>
    </template>
    <p v-else-if="help.kind === 'ssh'">
      {{ help.host }} refused the SSH key it was offered, or was offered none. Add your key to the SSH agent (<code class="text-fg"
        >ssh-add</code
      >), then try again.
    </p>
    <p v-else>
      Git has no saved username and password for {{ help.host }}. Sign in to it once from a terminal, with a credential helper that keeps
      what you enter, then try again.
    </p>
  </div>
</template>

<script setup lang="ts">
import { watch } from 'vue';
import Button from '@apackdev/ui/design/Button';
import { useState } from '#generated/fe.ts';
import type { ProgressDuring, SignInHelp } from '#features/sourceControl/be/types.ts';
import GitHubAccount from '../github/GitHubAccount.vue';
import { useCommit } from './useCommit.ts';

const { help, during } = defineProps<{
  help: SignInHelp;
  /** What was refused for want of the sign-in, which runs again once there is one */
  during?: ProgressDuring;
}>();

const { status, part } = useCommit();
const { state: remotes, send } = useState(() => part('remotes'));
const { child } = useState('code');
const { state: github } = useState(() => child('github'));

function setUp() {
  const { hasUpstream = true, commitsAhead = 0, commitsBehind = 0 } = status.value ?? {};
  send({
    type: 'SET_UP_SIGN_IN',
    host: help.host,
    ...(during === 'push' && { interrupted: { during, commits: hasUpstream ? commitsAhead : null } }),
    ...(during === 'pull' && { interrupted: { during, commits: commitsBehind } }),
  });
}

// Signing in here is git's sign-in too, so what was refused runs again as soon as there is one
watch(
  () => github.value?.data.account,
  (now, before) => {
    if (now && !before && help.kind === 'github') setUp();
  },
);
</script>
