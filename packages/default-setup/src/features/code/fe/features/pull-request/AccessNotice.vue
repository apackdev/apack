<template>
  <!-- The sign-in itself, here where it is needed -->
  <div v-if="blocked?.reason === 'signed-out'" class="shrink-0 space-y-2 border-b border-line p-3">
    <!-- One that is held and GitHub no longer takes looks like any other -->
    <p v-if="github?.data.account" class="text-sm text-warning">{{ blocked.message }}</p>
    <GitHubAccount />
  </div>
  <Banner v-else-if="blocked" tone="warning">
    {{ blocked.message }}
    <template v-if="blocked.reason !== 'not-github'" #actions>
      <Button variant="link" tone="warning" @click="openSettings('help')">Learn more</Button>
    </template>
  </Banner>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { openSettings } from '@apackdev/sdk/fe';
import Banner from '@apackdev/ui/design/Banner';
import Button from '@apackdev/ui/design/Button';
import { useState } from '#generated/fe.ts';
import GitHubAccount from '../github/GitHubAccount.vue';
import { usePullRequest } from './usePullRequest.ts';

/** Why GitHub shows the app nothing of the repository's pull requests, where it doesn't */
const { open } = usePullRequest();
const { child } = useState('code');
const { state: github } = useState(() => child('github'));

const blocked = computed(() => (open.value && open.value.data.access !== 'ok' ? open.value.data.access : null));
</script>
