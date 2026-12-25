<template>
  <!-- What can be done about a remote that asked for a sign-in git does not have -->
  <div class="text-xs text-fg-muted" data-testid="sign-in-help">
    <template v-if="help.kind === 'github'">
      <template v-if="github?.data.account">
        <p>
          GitHub didn't accept apack's sign-in as {{ github.data.account.login }} for this repository. It may need more access, or your
          organization's single sign-on. Sign out and in again in Settings → Code, then try again.
        </p>
        <Button size="sm" class="mt-1.5" data-testid="sign-in-try-again" :loading="remotes?.pending.signIn" @click="setUp"
          >Try again</Button
        >
      </template>
      <template v-else>
        <p class="mb-1.5">
          Git isn't signed in to {{ help.host }}. Sign in to GitHub to use that sign-in for Git in apack. Your own Git settings don't
          change.
        </p>
        <GitHubAccount />
      </template>
    </template>
    <p v-else-if="help.kind === 'ssh'">
      {{ help.host }} didn't accept your SSH key, or didn't get one. Add your key to the SSH agent (<code class="text-fg">ssh-add</code>),
      then try again.
    </p>
    <p v-else>
      Git has no saved sign-in for {{ help.host }}. Sign in once from a terminal, with a credential helper that saves your password, then
      try again.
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
