<template>
  <div class="flex h-screen flex-col bg-base text-fg">
    <div class="flex flex-1 min-h-0 overflow-hidden">
      <main
        :aria-label="activeSurface.label"
        class="flex min-w-0 flex-1 flex-col overflow-hidden border-b border-line bg-surface"
        :style="{
          width:
            canShowPanel && shell.data.panelSizes.inspectionWidth > 0 ? `calc(100% - ${shell.data.panelSizes.inspectionWidth}px)` : '100%',
        }"
      >
        <SurfaceHeader
          :breadcrumbs="isAwaited ? [] : trail.crumbs"
          :menu-items="isAwaited ? [] : allMenuItems"
          :header-class="activeSurface.options?.headerClass"
          @crumb-click="(target: string, info?: unknown) => send({ type: 'TRAIL_CLICK', target, info })"
          @menu-action="handleMenuAction"
        >
          <div class="mr-3 flex h-full items-center border-r border-line pr-3"><WindowControls /></div>
        </SurfaceHeader>
        <div class="min-h-0 flex-1 overflow-y-auto">
          <SurfacePane v-if="!isAwaited" :surface="activeSurface" area="canvas" :target="trail.target ?? ''" />
        </div>
      </main>

      <PanelResizer
        v-if="canShowPanel"
        orientation="horizontal"
        label="Resize side panel"
        @resize="handleInspectionResize"
        @click="send({ type: 'TOGGLE_INSPECTION_PANEL' })"
      />

      <InspectionPanel
        v-if="canShowPanel && shell.data.panelSizes.inspectionWidth > 0"
        :style="{ width: `${shell.data.panelSizes.inspectionWidth}px` }"
        :label="`${activeSurface.label} side panel`"
      >
        <SurfacePane :surface="activeSurface" area="panel" />
      </InspectionPanel>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, watchEffect } from 'vue';
import { PanelRight } from 'lucide-vue-next';
import { applicationState } from '@/main';
import InspectionPanel from '@/views/layout/InspectionPanel.vue';
import PanelResizer from '@apackdev/ui/design/PanelResizer';
import SurfaceHeader, { type HeaderMenuItem } from '@/views/layout/SurfaceHeader.vue';
import SurfacePane from '@/views/layout/SurfacePane.vue';
import WindowControls from '@/views/layout/WindowControls.vue';
import { useSurfaceAwaited } from '@/views/layout/useSurfaceAwaited';
import { useSurfaceTrail } from '@/views/layout/useSurfaceTrail';
import type { ContextMenuItem } from '@apackdev/sdk/fe';
import { SIDE_PANEL_COMMAND, useHostState } from '@apackdev/host/fe';

const send = applicationState.send;

const { state: shell } = useHostState('application');
const activeSurface = computed(() => {
  void shell.value.data.surfaceGenerations[shell.value.data.activeSurfaceId];
  return applicationState.surface(shell.value.data.activeSurfaceId)!;
});
const trail = useSurfaceTrail(activeSurface);
const isAwaited = useSurfaceAwaited();

// What the system lists the window by, in the app's Window menu for one
watchEffect(() => {
  if (!isAwaited.value) document.title = `${activeSurface.value.label} — apack`;
});

const canShowPanel = computed(() => !!activeSurface.value.panel);
const isPanelOpen = computed(() => shell.value.data.panelSizes.inspectionWidth > 0);

const allMenuItems = computed<HeaderMenuItem[]>(() => [
  ...trail.value.menuItems,
  ...(canShowPanel.value
    ? [
        {
          label: 'Side panel',
          icon: PanelRight,
          shortcut: shell.value.data.windowCommands.find(({ key }) => key === SIDE_PANEL_COMMAND)?.shortcut,
          event: { type: 'APP_TOGGLE_INSPECTION_PANEL' },
          isActive: isPanelOpen.value,
          separator: trail.value.menuItems.length > 0,
        },
      ]
    : []),
]);

const handleInspectionResize = (delta: number) => {
  const newWidth = shell.value.data.panelSizes.inspectionWidth - delta;
  send({ type: 'RESIZE_PANEL', panel: 'inspection', size: newWidth });
};

const handleMenuAction = (event: ContextMenuItem['event']) => {
  if (event.type === 'APP_TOGGLE_INSPECTION_PANEL') {
    send({ type: 'TOGGLE_INSPECTION_PANEL' });
    return;
  }

  // A menu item's event is whatever the surface that raised it put there, so the payload is checked rather than
  // assumed: without this a menu item declaring no `text` would copy the string "undefined".
  if (event.type === 'APP_COPY_TO_CLIPBOARD' && typeof event.text === 'string') {
    navigator.clipboard.writeText(event.text);
    return;
  }

  applicationState.sendToSurface(shell.value.data.activeSurfaceId, event);
};
</script>
