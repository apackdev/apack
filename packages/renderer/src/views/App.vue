<script setup lang="ts">
import WebApp from './WebApp.vue';
import SettingsRecovery from './settings/SettingsRecovery.vue';
import { useSettingsRecovery } from '@/runtime/settings';
import SurfacePopoutApp from './SurfacePopoutApp.vue';
import WindowPalette from './palette/WindowPalette.vue';
import ShellPrompts from './prompts/ShellPrompts.vue';
import UpdateButton from './updates/UpdateButton.vue';
import { useHostState } from '@apackdev/host/fe';
import { within } from '@apackdev/state';
import { useGestureKeys } from '@apackdev/ui/composables/useGestureKeys';
import { computed, onScopeDispose, shallowRef } from 'vue';
import { fePacks } from '@/runtime/packs';

useGestureKeys();
const recovery = useSettingsRecovery();
/**
 * What a pack brings for a place of the app's, asked for again whenever the packs change: this window is mounted before
 * any pack's frontend has loaded, since the shell loads each, the shipped one's too, once the backend says which run
 */
function useAppExtension(place: string) {
  const component = shallowRef(fePacks.appExtension(place));
  onScopeDispose(
    fePacks.onChanged(() => {
      component.value = fePacks.appExtension(place);
    }),
  );
  return component;
}
const WelcomeComponent = useAppExtension('welcome');
const TourComponent = useAppExtension('tour');
const { state: shell } = useHostState('application');
const isWelcome = computed(() => shell.value.at === 'onboarding.letter');
const isConnecting = computed(() => shell.value.at === 'running.connecting');
const query = new URLSearchParams(window.location.search);
const isSurfacePopout = query.get('popout') === 'surface';
/** The main window has no toolbar, whose the newer version of the app is otherwise: while somebody new is set up, or the settings are mended */
const isWithoutToolbar = computed(() => !isSurfacePopout && (recovery.value !== undefined || within(shell.value, 'onboarding')));
/** This app is the copy that shows a person around: the main process says so to its main window */
const isTour = query.has('tour');
/** The welcome letter, which a pack's frontend may still bring, and the wait for the backend are drawn over every dialog */
const isCovered = computed(() => !recovery.value && (isConnecting.value || isWelcome.value));
</script>

<template>
  <SettingsRecovery v-if="recovery" :recovery="recovery" />
  <template v-else>
    <!-- Welcome modal overlay (first-time users) -->
    <component v-if="isWelcome && WelcomeComponent" :is="WelcomeComponent" />
    <!-- Main web app component (always rendered, surfaces show own loading states) -->
    <SurfacePopoutApp v-if="isSurfacePopout" />
    <WebApp v-else />

    <!-- Over everything while the backend is awaited -->
    <Transition leave-active-class="transition-opacity duration-normal" leave-to-class="opacity-0">
      <div v-if="isConnecting" class="fixed inset-0 z-toast bg-base/85" />
    </Transition>
  </template>
  <UpdateButton v-if="isWithoutToolbar" class="fixed bottom-0 left-4" />
  <WindowPalette />
  <ShellPrompts :covered="isCovered" />
  <!-- It drives all of the above, and is drawn over it -->
  <component v-if="isTour && TourComponent" :is="TourComponent" />
</template>
