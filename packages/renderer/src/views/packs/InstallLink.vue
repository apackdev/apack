<template>
  <InstallReview
    v-if="isUncovered && packs.data.reviewingInstall"
    :request="packs.data.reviewingInstall"
    @confirm="send({ type: 'UI.CONFIRM_INSTALL' })"
    @decline="send({ type: 'UI.DECLINE_INSTALL' })"
  />
</template>

<script setup lang="ts">
// What a link that asks for a pack puts to the user. It is the window's rather than the Packs surface's, which a link
// opens but which is not always drawn: onboarding shows the chat alone, and the surface the user last had open takes its
// place when the link is what started the app.
import { computed, watch } from 'vue';
import { within } from '@apackdev/state';
import { HOST, useHostState } from '@apackdev/host/fe';
import { notify } from '@apackdev/sdk/fe';
import InstallReview from './InstallReview.vue';

const { state: shell } = useHostState('application');
const { state: packs, send } = useHostState('packs');

const isOnboarding = computed(() => within(shell.value, 'onboarding.wizard'));
/** The welcome letter, the page before there is a connection and the error page are drawn over every dialog */
const isUncovered = computed(() => isOnboarding.value || within(shell.value, 'running.connected'));

/** Where the Packs surface is drawn, and stays: the surface the user last had open may still be loading, to take its place */
const isOnPacks = computed(() => {
  const { activeSurfaceId, pendingSurfaceId } = shell.value.data;
  return !isOnboarding.value && activeSurfaceId === HOST.packs && !pendingSurfaceId;
});

// The Packs surface says what went wrong where it is drawn. Anywhere else it is said here, once, and then done with
let shownThere: string | null = null;
watch(
  [() => packs.value.data.error, isUncovered, isOnPacks],
  ([error]) => {
    if (!error) shownThere = null;
    if (!error || !isUncovered.value || error === shownThere) return;
    if (isOnPacks.value) {
      shownThere = error;
      return;
    }
    notify({ kind: 'error', title: "Couldn't install the pack", text: error });
    send({ type: 'UI.DISMISS_ERROR' });
  },
  { immediate: true },
);
</script>
