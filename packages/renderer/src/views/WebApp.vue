<template>
  <!-- data-active-surface is the active surface as rendered. Vue writes it in the same flush that swaps the
     canvas below, so a test can wait for a navigation to be on screen rather than sleep after it. -->
  <div class="flex flex-col h-screen" :data-active-surface="shell.data.activeSurfaceId">
    <!-- `min-h-0 flex-1`: sized by its content, it would have a long list laid out twice for each letter typed beside it -->
    <div class="flex min-h-0 flex-1 overflow-hidden">
      <!-- Left Toolbar (hidden during onboarding) -->
      <Toolbar
        v-if="!isOnboarding"
        :surfaces="surfaces"
        :active-surface="isAwaited ? undefined : activeSurface"
        :attention="shell.data.attention"
        :attention-problems="Object.values(shell.data.attentionProblems)"
        :search-shortcut="shortcutOf(PALETTE_COMMAND)"
        :next-shortcut="shortcutOf(NEXT_ATTENTION_COMMAND)"
        @search="send({ type: 'OPEN_PALETTE' })"
        @open-attention="(key: string) => send({ type: 'OPEN_ATTENTION', key })"
        @select-surface="(id: string) => send({ type: 'SELECT_SURFACE', surface: id })"
        @open-surface="(id: string) => send({ type: 'OPEN_SURFACE', surface: id, events: [] })"
        @set-visible="(surface: string, visible: boolean) => send({ type: 'SET_SURFACE_VISIBILITY', surface, visible })"
      />

      <!-- Main Area -->
      <div
        class="flex flex-grow overflow-hidden"
        :style="{ paddingRight: canShowPanel && shell.data.panelSizes.inspectionWidth === 0 ? '2px' : '0' }"
      >
        <div
          ref="area"
          class="flex flex-col flex-grow overflow-hidden"
          :style="{
            minWidth: '350px',
            width:
              canShowPanel && shell.data.panelSizes.inspectionWidth > 0
                ? `calc(100% - ${shell.data.panelSizes.inspectionWidth}px)`
                : '100%',
          }"
        >
          <!-- Only its header is drawn while the chat has the rest of the window, and an empty one while onboarding.
               `min-h-0`: sized by its content, a long list in it would push the bar of a shut chat out of the window -->
          <CanvasArea
            :header-only="isCanvasShut"
            :class="isShut ? 'min-h-0 flex-1' : 'flex-none'"
            :style="{ height: isShut || isCanvasShut ? undefined : `${shell.data.panelSizes.canvasHeight}%` }"
            @crumb-click="(target: string, info?: unknown) => send({ type: 'TRAIL_CLICK', target, info })"
            @menu-action="handleMenuAction"
            :breadcrumbs="isOnboarding || isAwaited ? [] : trail.crumbs"
            :menu-items="isOnboarding || isAwaited ? [] : allMenuItems"
            :label="canvasSurface.label"
            :header-class="canvasSurface.options?.headerClass"
          >
            <SurfacePane v-if="!isAwaited" :surface="canvasSurface" area="canvas" :target="trail.target ?? ''" />
          </CanvasArea>

          <!-- Vertical Resizer (hidden during onboarding) -->
          <PanelResizer
            v-if="!isOnboarding"
            orientation="vertical"
            label="Resize main area"
            :collapsed="chatMaximized || isShut"
            @resize="handleCanvasResize"
            @click="handleCanvasClick"
            @right-click="chatMaximized ? handleChatRestore() : handleChatMaximize()"
          />

          <!-- The chat has what is left below the canvas. One that is shut is as tall as what it leaves there itself -->
          <section aria-label="Chat" class="relative flex flex-col bg-surface" :class="isShut ? 'flex-none' : 'min-h-0 flex-1'">
            <!-- The chat is the default pack's, so there is none until a pack has claimed the default -->
            <SurfacePane v-if="defaultSurface" :surface="defaultSurface" area="chat" />
          </section>
        </div>

        <!-- Horizontal Resizer (hidden during onboarding) -->
        <PanelResizer
          v-if="canShowPanel && !isOnboarding"
          orientation="horizontal"
          label="Resize side panel"
          :collapsed="!isPanelOpen"
          @resize="handleInspectionResize"
          @click="handleInspectionClick"
        />

        <!-- The side panel (hidden during onboarding) -->
        <InspectionPanel
          v-if="canShowPanel && shell.data.panelSizes.inspectionWidth > 0 && !isOnboarding"
          :style="{ width: `${shell.data.panelSizes.inspectionWidth}px` }"
          :label="`${activeSurface.panel ? activeSurface.label : fallbackSurface?.label} side panel`"
        >
          <SurfacePane v-if="activeSurface.panel" :surface="activeSurface" area="panel" />
          <SurfacePane v-else-if="fallbackShown && fallbackSurface" :surface="fallbackSurface" area="panel" />
        </InspectionPanel>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onScopeDispose, shallowRef, useTemplateRef, watch } from 'vue';
import { within } from '@apackdev/state';
import { CircleHelp, Settings as SettingsIcon, ExternalLink, PanelRight, PanelTop, Terminal } from 'lucide-vue-next';
import Toolbar from '@/views/layout/Toolbar.vue';
import { popOut } from '@/views/layout/popout';
import { useSurfaceNavigation } from '@/views/layout/surface-navigation';
import CanvasArea from '@/views/layout/CanvasArea.vue';
import type { HeaderMenuItem } from '@/views/layout/SurfaceHeader.vue';
import InspectionPanel from '@/views/layout/InspectionPanel.vue';
import PanelResizer from '@apackdev/ui/layout/panel-resizer';
import { applicationState } from '@/main';
import { NEXT_ATTENTION_COMMAND, PALETTE_COMMAND, SIDE_PANEL_COMMAND, useHostState } from '@apackdev/host/fe';
import { isChatShut, openSettings } from '@apackdev/sdk/fe';
import { useHasSettings } from '@/runtime/settings';
import SurfacePane from '@/views/layout/SurfacePane.vue';
import { useSurfaceAwaited } from '@/views/layout/useSurfaceAwaited';
import { useSurfaceTrail } from '@/views/layout/useSurfaceTrail';
import { useContextualHelp } from '@/views/settings/contextual-help';
const { hasHelp, openFeatureHelp } = useContextualHelp();
import type { ContextMenuItem } from '@apackdev/sdk/fe';

const send = applicationState.send;

const { state: shell } = useHostState('application');
const surfaces = useSurfaceNavigation();
const shortcutOf = (command: string) => shell.value.data.windowCommands.find(({ key }) => key === command)?.shortcut;
const hasSettings = useHasSettings();
const chatMaximized = computed(() => shell.value.data.panelSizes.chatMaximized ?? false);
const isOnboarding = computed(() => within(shell.value, 'onboarding'));
/** The canvas is no more than its header, or the chat no more than its bar: never both */
const isCanvasShut = computed(() => isOnboarding.value || chatMaximized.value);
const isShut = computed(() => !isCanvasShut.value && isChatShut(shell.value.data.panelSizes));
const isAwaited = useSurfaceAwaited();

const activeSurface = computed(() => {
  void shell.value.data.surfaceGenerations[shell.value.data.activeSurfaceId];
  return applicationState.surface(shell.value.data.activeSurfaceId)!;
});
const defaultSurface = computed(() => {
  const id = shell.value.data.defaultSurfaceId;
  if (!id) return null;
  void shell.value.data.surfaceGenerations[id];
  return applicationState.surface(id) ?? null;
});

/** The surface offering its panel for surfaces without one (`fallbackPanel`), which says itself when it shows */
const fallbackSurface = computed(() => {
  void shell.value.data.surfaceIds;
  void shell.value.data.surfaceGenerations;
  return applicationState.surfaces().find((p) => p.fallbackPanel && p.panel);
});
const fallbackState = shallowRef<{ readonly at: string; readonly data: unknown } | undefined>(undefined);
const readFallback = () => {
  const surface = fallbackSurface.value;
  if (!surface) {
    fallbackState.value = undefined;
    return;
  }
  const snap = applicationState.system.read({ ref: surface.id }) as { at?: string; data?: unknown } | undefined;
  fallbackState.value = snap ? { at: snap.at ?? '', data: snap.data } : undefined;
};
watch(() => fallbackSurface.value?.id, readFallback, { immediate: true, flush: 'sync' });
onScopeDispose(
  applicationState.system.subscribe((changed) => {
    const id = fallbackSurface.value?.id;
    if (id && changed.includes(id)) readFallback();
  }),
);
const fallbackShown = computed(() => !!fallbackState.value && !!fallbackSurface.value?.fallbackPanel?.isShown(fallbackState.value));

// The default pack's canvas when the default toggle is on, and the open surface's otherwise. `defaultSurface`
// is null until a pack claims it, which is every window's first moment, so the open surface is the fallback
const canvasSurface = computed(() => (shell.value.data.defaultToggles.canvas ? defaultSurface.value : null) ?? activeSurface.value);
const trail = useSurfaceTrail(canvasSurface);

const currentSurfaceId = computed(() => canvasSurface.value.id);

const canShowPanel = computed(() => fallbackShown.value || !!activeSurface.value.panel);
const isPanelOpen = computed(() => shell.value.data.panelSizes.inspectionWidth > 0);

const allMenuItems = computed<HeaderMenuItem[]>(() => {
  const surfaceItems = trail.value.menuItems;

  const defaultItems: HeaderMenuItem[] = [
    ...(hasHelp(currentSurfaceId.value)
      ? [{ label: 'Help', icon: CircleHelp, event: { type: 'APP_OPEN_SURFACE_HELP', surfaceId: currentSurfaceId.value } }]
      : []),
    {
      label: 'Open in new window',
      icon: ExternalLink,
      event: { type: 'APP_POPOUT_SURFACE', surfaceId: currentSurfaceId.value },
      separator: surfaceItems.length > 0,
    },
    ...(hasSettings(currentSurfaceId.value)
      ? [{ label: 'Settings', icon: SettingsIcon, event: { type: 'APP_OPEN_FEATURE_SETTINGS' } }]
      : []),
    {
      label: 'Main area',
      icon: PanelTop,
      event: { type: 'APP_TOGGLE_CANVAS' },
      isActive: !chatMaximized.value,
    },
    ...(canShowPanel.value
      ? [
          {
            label: 'Side panel',
            icon: PanelRight,
            shortcut: shortcutOf(SIDE_PANEL_COMMAND),
            event: { type: 'APP_TOGGLE_INSPECTION_PANEL' },
            isActive: isPanelOpen.value,
          },
        ]
      : []),
    ...(fallbackSurface.value
      ? [
          {
            label: fallbackSurface.value.fallbackPanel!.label,
            icon: Terminal,
            event: { type: 'APP_TOGGLE_FALLBACK_PANEL' },
            isActive: fallbackShown.value,
          },
        ]
      : []),
  ];

  return [...surfaceItems, ...defaultItems];
});

const handleMenuAction = (event: ContextMenuItem['event']) => {
  if (event.type === 'APP_TOGGLE_CANVAS') {
    send({ type: chatMaximized.value ? 'RESTORE_CHAT' : 'MAXIMIZE_CHAT' });
    return;
  }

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

  if (event.type === 'APP_TOGGLE_FALLBACK_PANEL') {
    const surface = fallbackSurface.value;
    if (surface?.fallbackPanel) applicationState.sendToSurface(surface.id, surface.fallbackPanel.toggle);
    return;
  }

  if (event.type === 'APP_OPEN_SURFACE_HELP' && typeof event.surfaceId === 'string') {
    openFeatureHelp(event.surfaceId);
    return;
  }

  if (event.type === 'APP_OPEN_FEATURE_SETTINGS') {
    openSettings({ kind: 'feature', featureRef: currentSurfaceId.value });
    return;
  }

  if (event.type === 'APP_POPOUT_SURFACE') {
    void popOut(surfaces.value.find((item) => item.id === event.surfaceId) ?? activeSurface.value);
    return;
  }

  applicationState.sendToSurface(canvasSurface.value.id, event);
};

/** What the chat keeps at least of the height they share, in pixels: room for what a message is written in */
const MIN_CHAT_HEIGHT = 180;

const area = useTemplateRef('area');

// Guard so drag-to-restore only fires once per maximized drag
let maxRestored = false;

const handleCanvasResize = (delta: number) => {
  if (chatMaximized.value) {
    if (!maxRestored) {
      maxRestored = true;
      handleChatRestore(true);
    }
    return;
  }
  maxRestored = false;
  const { clientHeight } = area.value!;
  const canvas = (shell.value.data.panelSizes.canvasHeight / 100) * clientHeight + delta;
  resizeCanvas(Math.min(canvas, clientHeight - MIN_CHAT_HEIGHT));
};

/** Gives the canvas so many pixels of the height it shares with the chat */
const resizeCanvas = (height: number) => send({ type: 'RESIZE_PANEL', panel: 'canvas', size: (height / area.value!.clientHeight) * 100 });

const handleInspectionResize = (delta: number) => {
  const newWidth = shell.value.data.panelSizes.inspectionWidth - delta;
  send({ type: 'RESIZE_PANEL', panel: 'inspection', size: newWidth });
};

const handleCanvasClick = () => {
  if (chatMaximized.value) {
    handleChatRestore();
    return;
  }
  if (isShut.value) send({ type: 'SHOW_CHAT' });
  else send({ type: 'RESIZE_PANEL', panel: 'canvas', size: 95 });
};

const handleChatMaximize = () => send({ type: 'MAXIMIZE_CHAT' });
const handleChatRestore = (maxChat = false) => {
  send({ type: 'RESTORE_CHAT' });
  if (maxChat) resizeCanvas(MIN_CHAT_HEIGHT);
};

const handleInspectionClick = () => {
  // Toggle inspection panel between collapsed and default
  send({ type: 'TOGGLE_INSPECTION_PANEL' });
};
</script>
