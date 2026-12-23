<script setup lang="ts">
import WebApp from './WebApp.vue';
import SettingsRecovery from './settings/SettingsRecovery.vue';
import { useSettingsRecovery } from '@/runtime/settings';
import SurfacePopoutApp from './SurfacePopoutApp.vue';
import WindowPalette from './palette/WindowPalette.vue';
import ShellPrompts from './prompts/ShellPrompts.vue';
import { useHostState } from '@apackdev/host/fe';
import { useGestureKeys } from '@apackdev/ui/composables/useGestureKeys';
import { computed, onScopeDispose, shallowRef } from 'vue';
import { fePacks } from '@/runtime/packs';

useGestureKeys();
const recovery = useSettingsRecovery();
/**
 * Re-read, never read once: this window mounts before any pack's frontend has loaded — `main.ts` registers
 * none, and the shell loads every one, the app's own included, once the bus says which packs are running. The
 * slot is drawn while the shell has the `welcome` tag, which is that same window, so a one-shot read is
 * always `undefined` and a pack contributing a welcome screen has nothing drawn for it on the one boot it is
 * meant for.
 */
const WelcomeComponent = shallowRef(fePacks.getAppExtension('welcome'));
onScopeDispose(
  fePacks.onChanged(() => {
    WelcomeComponent.value = fePacks.getAppExtension('welcome');
  }),
);
const { state: shell } = useHostState('application');
const isWelcome = computed(() => shell.value.at === 'onboarding.letter');
const isConnecting = computed(() => shell.value.at === 'running.connecting');
const isSurfacePopout = new URLSearchParams(window.location.search).get('popout') === 'surface';
/** The welcome letter, which a pack's frontend may still bring, and the wait for the backend are drawn over every dialog */
const isCovered = computed(() => !recovery.value && (isConnecting.value || (isWelcome.value && !isSurfacePopout)));
</script>

<template>
  <SettingsRecovery v-if="recovery" :recovery="recovery" />
  <template v-else>
    <!-- Welcome modal overlay (first-time users) -->
    <component v-if="isWelcome && !isSurfacePopout && WelcomeComponent" :is="WelcomeComponent" />
    <!-- Main web app component (always rendered, surfaces show own loading states) -->
    <SurfacePopoutApp v-if="isSurfacePopout" />
    <WebApp v-else />

    <!-- Over everything while the backend is awaited -->
    <Transition leave-active-class="transition-opacity duration-normal" leave-to-class="opacity-0">
      <div v-if="isConnecting" class="fixed inset-0 z-toast bg-base/85" />
    </Transition>
  </template>
  <WindowPalette />
  <ShellPrompts :covered="isCovered" />
</template>
