<template>
  <div v-if="github?.at === 'signingIn'" class="flex flex-col items-start gap-3">
    <template v-if="code">
      <p class="text-sm">
        Your code is copied. Paste it at
        <Button variant="link" tone="accent" @click="openInBrowser(code.verificationUri)">{{ code.verificationUri }}</Button>
        in your browser, then approve apack.
      </p>
      <div class="flex items-center gap-2">
        <code class="select-all rounded-md bg-sunken px-3 py-1 text-lg tracking-widest">{{ code.userCode }}</code>
        <CopyButton :key="code.userCode" :text="code.userCode" label="Copy code" size="md" />
      </div>
    </template>
    <p role="status" class="flex items-center gap-2 text-xs text-fg-subtle">
      <Spinner size="sm" />
      {{ code ? 'Waiting for your approval on GitHub…' : 'Getting a code from GitHub…' }}
    </p>
    <Button @click="send({ type: 'github.CANCEL_SIGN_IN' })">Cancel</Button>
  </div>

  <div v-else>
    <div v-if="account" class="flex min-w-0 items-start gap-3">
      <img v-if="account.avatarUrl" :src="account.avatarUrl" alt="" class="h-8 w-8 shrink-0 rounded-full" />
      <ActionRow
        class="flex-1"
        :label="`Signed in as ${account.login}`"
        help="Signing out removes the sign-in from apack. It stays valid on GitHub until you revoke it there under Settings → Applications."
      >
        <Button @click="send({ type: 'github.SIGN_OUT' })">Sign out</Button>
      </ActionRow>
    </div>
    <ActionRow
      v-else
      :label="account === undefined ? 'Checking sign-in…' : 'Not signed in'"
      help="Sign in to open and review pull requests, and to push to GitHub over HTTPS."
    >
      <Button :disabled="account === undefined" @click="send({ type: 'github.SIGN_IN' })">Sign in to GitHub</Button>
    </ActionRow>
    <p v-if="github?.data.failure" role="alert" class="mt-2 text-xs text-danger">{{ github.data.failure.message }}</p>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted } from 'vue';
import ActionRow from '@apackdev/ui/design/ActionRow';
import Button from '@apackdev/ui/design/Button';
import CopyButton from '@apackdev/ui/design/CopyButton';
import Spinner from '@apackdev/ui/design/Spinner';
import { useState } from '#generated/fe.ts';

/** Who the app is signed in to GitHub as, and the way in and out */
const { child } = useState('code');
const { state: github, send } = useState(() => child('github'));

const account = computed(() => github.value?.data.account);
const code = computed(() => github.value?.data.code ?? null);

// The system browser, where the user is signed in to GitHub, rather than a tab in the app
const openInBrowser = (url: string) => {
  void window.electronAPI?.shell.openExternal(url);
};

onMounted(() => send({ type: 'github.GET_ACCOUNT' }));
</script>
