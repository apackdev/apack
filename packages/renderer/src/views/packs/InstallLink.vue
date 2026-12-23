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
import { useHostState } from '@apackdev/host/fe';
import { globalToast } from '@/adapters/toast';
import InstallReview from './InstallReview.vue';

const { state: shell } = useHostState('application');
const { state: packs, send } = useHostState('packs');

const isOnboarding = computed(() => within(shell.value, 'onboarding.wizard'));
/** The welcome letter, the page before there is a connection and the error page are drawn over every dialog */
const isUncovered = computed(() => isOnboarding.value || within(shell.value, 'running.connected'));

// The Packs surface says what went wrong where it is drawn. Here it is said once, and then done with
watch(
  () => (isOnboarding.value ? packs.value.data.error : null),
  (error) => {
    if (!error) return;
    globalToast.error("Couldn't install the pack", error);
    send({ type: 'UI.DISMISS_ERROR' });
  },
  { immediate: true },
);
</script>
