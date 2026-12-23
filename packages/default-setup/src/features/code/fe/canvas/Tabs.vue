<template>
  <div v-if="tabs.length > 0 || tabGroups.length > 0" ref="bar" class="flex flex-col flex-shrink-0">
    <!-- Pinned tabs row -->
    <div
      v-if="rows.pinned.tabs.length > 0 || rows.pinned.groups.length > 0"
      ref="pinnedContainer"
      role="presentation"
      class="tab-container relative flex items-center min-h-[2.5rem] overflow-x-auto overflow-y-visible bg-neutral-900 border-b border-neutral-800"
      data-container="pinned"
      @dragover="handleDragOver"
      @drop="handleDrop"
      @dragleave="handleDragLeave"
    >
      <!-- Drop indicator for pinned -->
      <div
        v-if="isPinnedContext(dropPosition.context) && dropPosition.index !== null && draggedTab"
        class="absolute top-0 bottom-0 w-0.5 pointer-events-none z-50 transition-opacity bg-blue-500"
        :style="getDropIndicatorStyle()"
      ></div>

      <!-- Pinned groups -->
      <template v-for="{ group, tabs: groupTabs } in rows.pinned.groups" :key="group.id">
        <!-- Group label -->
        <GroupLabel
          :group-id="group.id"
          :name="group.name"
          :color="group.color"
          :is-collapsed="group.isCollapsed"
          :is-pinned="true"
          :is-drag-over="dragOverGroupId === group.id"
          :tab-count="groupTabs.length"
          @toggle="$emit('toggle-group-collapse', group.id)"
          @rename="(name: string) => $emit('rename-group', group.id, name)"
          @change-color="(color: TabGroupColor) => $emit('change-group-color', group.id, color)"
          @ungroup-all="$emit('ungroup-all', group.id)"
          @close-all="$emit('close-all-in-group', group.id)"
          @delete="$emit('delete-group', group.id)"
          @pin-group="$emit('pin-group', group.id)"
          @unpin-group="$emit('unpin-group', group.id)"
          @group-drag-over="(e: DragEvent) => handleGroupDragOver(e, group.id)"
          @group-drag-leave="(e: DragEvent) => handleGroupDragLeave(e, group.id)"
          @group-drop="(e: DragEvent) => handleGroupDrop(e, group.id)"
        />

        <!-- Tabs in this pinned group (when expanded) -->
        <template v-if="!group.isCollapsed">
          <ContextMenuRoot v-for="tab in groupTabs" :key="tab.path">
            <ContextMenuTrigger as-child>
              <div
                role="presentation"
                class="relative flex items-center min-h-[2.5rem] border-r tab-item group border-neutral-800"
                :class="[draggedTab?.id === tab.path ? 'opacity-50' : '']"
                :style="{
                  borderTop: activeTabPath === tab.path ? `2px solid var(--color-${group.color})` : 'none',
                  borderBottom: `2px solid var(--color-${group.color})`,
                  backgroundColor:
                    activeTabPath === tab.path
                      ? `color-mix(in srgb, var(--color-${group.color}) 20%, rgb(28, 28, 30))`
                      : `color-mix(in srgb, var(--color-${group.color}) 10%, transparent)`,
                }"
                :data-tab-id="tab.path"
                :data-group-id="group.id"
                draggable="true"
                @dragstart="handleDragStart(draggable(tab), $event)"
                @dragend="handleDragEnd"
                @keydown="onTabKey($event, tab.path)"
                @dblclick="tab.isPreview && $emit('promote-preview', tab.path)"
              >
                <button
                  type="button"
                  :aria-label="`Close ${getTabLabel(tab)}`"
                  @click.stop="$emit('close', tab.path)"
                  class="flex items-center justify-center w-5 h-5 mx-1.5 transition-all rounded-sm opacity-0 group-hover:opacity-100 hover:bg-neutral-700"
                >
                  <X class="w-3 h-3" />
                </button>
                <TabFace
                  class="pr-3"
                  :tab="tab"
                  :icon="getTabIcon(tab)"
                  :label="getTabLabel(tab)"
                  :is-active="activeTabPath === tab.path"
                  :is-renaming="renamingTabPath === tab.path"
                  :shortcuts="tabShortcuts"
                  @select="$emit('select', tab.path)"
                  @rename="(name) => finishTabRename(tab, name)"
                  @cancel-rename="renamingTabPath = null"
                />
              </div>
            </ContextMenuTrigger>

            <ContextMenuPortal>
              <TabContextMenu
                :tab="tab"
                :tab-groups="tabGroups"
                :group-id="group.id"
                @rename="startTabRename(tab)"
                @keep-open="$emit('promote-preview', $event)"
                @pin-tab="pinTab(tab)"
                @unpin-tab="unpinTab(tab)"
                @remove-tab-from-group="$emit('remove-tab-from-group', $event)"
                @add-tab-to-group="$emit('add-tab-to-group', $event[0] ?? $event, $event[1])"
                @create-group="createNewGroupWithTab(tab)"
                @copy-path="copyRelativePath(tab)"
                @reveal-in-explorer="revealInExplorer(tab)"
                @kill-terminal="$emit('kill-terminal', $event)"
                @move-to-panel="$emit('move-to-panel', $event)"
              />
            </ContextMenuPortal>
          </ContextMenuRoot>
        </template>
      </template>

      <!-- Individual pinned tabs -->
      <ContextMenuRoot v-for="tab in rows.pinned.tabs" :key="tab.path">
        <ContextMenuTrigger as-child>
          <div
            role="presentation"
            class="relative flex items-center min-h-[2.5rem] border-r tab-item group border-neutral-800"
            :class="[
              activeTabPath === tab.path ? 'bg-neutral-850' : 'bg-neutral-900 hover:bg-neutral-800',
              draggedTab?.id === tab.path ? 'opacity-50' : '',
            ]"
            :style="{
              borderTop: activeTabPath === tab.path ? '2px solid rgb(59, 130, 246)' : 'none',
            }"
            :data-tab-id="tab.path"
            :data-context="'pinned'"
            draggable="true"
            @dragstart="handleDragStart(draggable(tab), $event)"
            @dragend="handleDragEnd"
            @keydown="onTabKey($event, tab.path)"
            @dblclick="tab.isPreview && $emit('promote-preview', tab.path)"
          >
            <TabFace
              class="px-3"
              :tab="tab"
              :icon="getTabIcon(tab)"
              :label="getTabLabel(tab)"
              :is-active="activeTabPath === tab.path"
              :is-renaming="renamingTabPath === tab.path"
              :shortcuts="tabShortcuts"
              :is-pinned="tab.isPinned"
              @select="$emit('select', tab.path)"
              @unpin="unpinTab(tab)"
              @rename="(name) => finishTabRename(tab, name)"
              @cancel-rename="renamingTabPath = null"
            />
          </div>
        </ContextMenuTrigger>

        <ContextMenuPortal>
          <TabContextMenu
            :tab="tab"
            :tab-groups="tabGroups"
            @rename="startTabRename(tab)"
            @keep-open="$emit('promote-preview', $event)"
            @pin-tab="pinTab(tab)"
            @unpin-tab="unpinTab(tab)"
            @remove-tab-from-group="$emit('remove-tab-from-group', $event)"
            @add-tab-to-group="$emit('add-tab-to-group', $event[0] ?? $event, $event[1])"
            @create-group="createNewGroupWithTab(tab)"
            @copy-path="copyRelativePath(tab)"
            @reveal-in-explorer="revealInExplorer(tab)"
            @kill-terminal="$emit('kill-terminal', $event)"
            @move-to-panel="$emit('move-to-panel', $event)"
          />
        </ContextMenuPortal>
      </ContextMenuRoot>
    </div>

    <!-- Main tabs row (groups + ungrouped) -->
    <div
      ref="mainContainer"
      role="presentation"
      class="tab-container relative flex items-center min-h-[2.5rem] overflow-x-auto overflow-y-visible bg-neutral-900 border-b border-neutral-800"
      data-container="main"
      @dragover="handleDragOver"
      @drop="handleDrop"
      @dragleave="handleDragLeave"
    >
      <!-- Drop indicator for main -->
      <div
        v-if="!isPinnedContext(dropPosition.context) && dropPosition.index !== null && draggedTab"
        class="absolute top-0 bottom-0 w-0.5 pointer-events-none z-50 transition-opacity"
        :style="getDropIndicatorStyle()"
      ></div>

      <!-- Groups inline (label + expanded tabs) -->
      <template v-for="{ group, tabs: groupTabs } in rows.main.groups" :key="group.id">
        <!-- Group label -->
        <GroupLabel
          :group-id="group.id"
          :name="group.name"
          :color="group.color"
          :is-collapsed="group.isCollapsed"
          :is-pinned="group.isPinned || false"
          :is-drag-over="dragOverGroupId === group.id"
          :tab-count="groupTabs.length"
          @toggle="$emit('toggle-group-collapse', group.id)"
          @rename="(name: string) => $emit('rename-group', group.id, name)"
          @change-color="(color: TabGroupColor) => $emit('change-group-color', group.id, color)"
          @ungroup-all="$emit('ungroup-all', group.id)"
          @close-all="$emit('close-all-in-group', group.id)"
          @delete="$emit('delete-group', group.id)"
          @pin-group="$emit('pin-group', group.id)"
          @unpin-group="$emit('unpin-group', group.id)"
          @group-drag-over="(e: DragEvent) => handleGroupDragOver(e, group.id)"
          @group-drag-leave="(e: DragEvent) => handleGroupDragLeave(e, group.id)"
          @group-drop="(e: DragEvent) => handleGroupDrop(e, group.id)"
        />

        <!-- Tabs in this group (when expanded) -->
        <template v-if="!group.isCollapsed">
          <ContextMenuRoot v-for="tab in groupTabs" :key="tab.path">
            <ContextMenuTrigger as-child>
              <div
                role="presentation"
                class="relative flex items-center min-h-[2.5rem] border-r tab-item group border-neutral-800"
                :class="[draggedTab?.id === tab.path ? 'opacity-50' : '']"
                :style="{
                  borderTop: activeTabPath === tab.path ? `2px solid var(--color-${group.color})` : 'none',
                  borderBottom: `2px solid var(--color-${group.color})`,
                  backgroundColor:
                    activeTabPath === tab.path
                      ? `color-mix(in srgb, var(--color-${group.color}) 20%, rgb(28, 28, 30))`
                      : `color-mix(in srgb, var(--color-${group.color}) 10%, transparent)`,
                }"
                :data-tab-id="tab.path"
                :data-group-id="group.id"
                draggable="true"
                @dragstart="handleDragStart(draggable(tab), $event)"
                @dragend="handleDragEnd"
                @keydown="onTabKey($event, tab.path)"
                @dblclick="tab.isPreview && $emit('promote-preview', tab.path)"
              >
                <button
                  type="button"
                  :aria-label="`Close ${getTabLabel(tab)}`"
                  @click.stop="$emit('close', tab.path)"
                  class="flex items-center justify-center w-5 h-5 mx-1.5 transition-all rounded-sm opacity-0 group-hover:opacity-100 hover:bg-neutral-700"
                >
                  <X class="w-3 h-3" />
                </button>
                <TabFace
                  class="pr-3"
                  :tab="tab"
                  :icon="getTabIcon(tab)"
                  :label="getTabLabel(tab)"
                  :is-active="activeTabPath === tab.path"
                  :is-renaming="renamingTabPath === tab.path"
                  :shortcuts="tabShortcuts"
                  @select="$emit('select', tab.path)"
                  @rename="(name) => finishTabRename(tab, name)"
                  @cancel-rename="renamingTabPath = null"
                />
              </div>
            </ContextMenuTrigger>

            <ContextMenuPortal>
              <TabContextMenu
                :tab="tab"
                :tab-groups="tabGroups"
                :group-id="group.id"
                @rename="startTabRename(tab)"
                @keep-open="$emit('promote-preview', $event)"
                @pin-tab="pinTab(tab)"
                @unpin-tab="unpinTab(tab)"
                @remove-tab-from-group="$emit('remove-tab-from-group', $event)"
                @add-tab-to-group="$emit('add-tab-to-group', $event[0] ?? $event, $event[1])"
                @create-group="createNewGroupWithTab(tab)"
                @copy-path="copyRelativePath(tab)"
                @reveal-in-explorer="revealInExplorer(tab)"
                @kill-terminal="$emit('kill-terminal', $event)"
                @move-to-panel="$emit('move-to-panel', $event)"
              />
            </ContextMenuPortal>
          </ContextMenuRoot>
        </template>
      </template>

      <!-- Ungrouped tabs inline -->
      <ContextMenuRoot v-for="tab in rows.main.tabs" :key="tab.path">
        <ContextMenuTrigger as-child>
          <div
            role="presentation"
            class="relative flex items-center min-h-[2.5rem] border-r tab-item group border-neutral-800"
            :class="[
              activeTabPath === tab.path ? 'bg-neutral-850' : 'bg-neutral-900 hover:bg-neutral-800',
              draggedTab?.id === tab.path ? 'opacity-50' : '',
            ]"
            :style="{
              borderTop: activeTabPath === tab.path ? '2px solid rgb(59, 130, 246)' : 'none',
            }"
            :data-tab-id="tab.path"
            :data-context="'ungrouped'"
            draggable="true"
            @dragstart="handleDragStart(draggable(tab), $event)"
            @dragend="handleDragEnd"
            @keydown="onTabKey($event, tab.path)"
            @dblclick="tab.isPreview && $emit('promote-preview', tab.path)"
          >
            <button
              type="button"
              :aria-label="`Close ${getTabLabel(tab)}`"
              @click.stop="$emit('close', tab.path)"
              class="flex items-center justify-center w-5 h-5 mx-1.5 transition-all rounded-sm opacity-0 group-hover:opacity-100 hover:bg-neutral-700"
            >
              <X class="w-3 h-3" />
            </button>
            <TabFace
              class="pr-3"
              :tab="tab"
              :icon="getTabIcon(tab)"
              :label="getTabLabel(tab)"
              :is-active="activeTabPath === tab.path"
              :is-renaming="renamingTabPath === tab.path"
              :shortcuts="tabShortcuts"
              @select="$emit('select', tab.path)"
              @rename="(name) => finishTabRename(tab, name)"
              @cancel-rename="renamingTabPath = null"
            />
          </div>
        </ContextMenuTrigger>

        <ContextMenuPortal>
          <TabContextMenu
            :tab="tab"
            :tab-groups="tabGroups"
            @rename="startTabRename(tab)"
            @keep-open="$emit('promote-preview', $event)"
            @pin-tab="pinTab(tab)"
            @unpin-tab="unpinTab(tab)"
            @remove-tab-from-group="$emit('remove-tab-from-group', $event)"
            @add-tab-to-group="$emit('add-tab-to-group', $event[0] ?? $event, $event[1])"
            @create-group="createNewGroupWithTab(tab)"
            @copy-path="copyRelativePath(tab)"
            @reveal-in-explorer="revealInExplorer(tab)"
            @kill-terminal="$emit('kill-terminal', $event)"
            @move-to-panel="$emit('move-to-panel', $event)"
          />
        </ContextMenuPortal>
      </ContextMenuRoot>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, watch } from 'vue';
import { X, GitCompare, Terminal, Play, Sparkle } from 'lucide-vue-next';
import type { OpenFile, TerminalTab, TabGroup as TabGroupType } from '#features/code/fe/state.ts';
import type { TabGroupColor } from '@apackdev/sdk/fe';
import type { ActionTab } from '#features/code/fe/features/actions/state.ts';
import type { PromptTab } from '#features/code/fe/features/prompts/state.ts';
import { getFileIcon } from '../utils/file-icons.ts';
import GroupLabel from '../components/GroupLabel.vue';
import TabContextMenu from '../components/TabContextMenu.vue';
import TabFace from './TabFace.vue';
import { arrangeTabs, useTabDragDrop, type DraggableTab } from '@apackdev/ui/composables/useTabDragDrop';
import { useTabKeys } from '@apackdev/ui/composables/useTabKeys';
import { ContextMenuRoot, ContextMenuTrigger, ContextMenuPortal } from 'reka-ui';

// Props
const props = defineProps<{
  tabs: readonly (OpenFile | TerminalTab | ActionTab | PromptTab)[];
  activeTabPath: string | null;
  baseDirectory?: string;
  tabGroups: readonly TabGroupType[];
}>();

// Emits
const emit = defineEmits<{
  select: [path: string];
  close: [path: string];
  reorder: [fromIndex: number, toIndex: number];
  'reveal-in-explorer': [path: string];
  'pin-tab': [path: string];
  'unpin-tab': [path: string];
  'pin-tab-at': [path: string, targetPath: string, side: 'left' | 'right'];
  'unpin-tab-at': [path: string, targetPath: string, side: 'left' | 'right'];
  'create-group': [name: string, tabPaths: string[]];
  'rename-group': [groupId: string, name: string];
  'change-group-color': [groupId: string, color: TabGroupColor];
  'delete-group': [groupId: string];
  'toggle-group-collapse': [groupId: string];
  'add-tab-to-group': [tabPath: string, groupId: string];
  'add-tab-to-group-at': [path: string, groupId: string, targetPath: string, side: 'left' | 'right'];
  'remove-tab-from-group': [path: string];
  'ungroup-all': [groupId: string];
  'close-all-in-group': [groupId: string];
  'pin-group': [groupId: string];
  'unpin-group': [groupId: string];
  'rename-terminal': [path: string, customTitle: string];
  'kill-terminal': [path: string];
  'move-to-panel': [path: string];
  'promote-preview': [path: string];
}>();

const draggable = (tab: OpenFile | TerminalTab | ActionTab | PromptTab): DraggableTab => ({
  id: tab.path,
  pinned: tab.isPinned,
  groupId: tab.groupId,
});

const rows = computed(() => arrangeTabs(props.tabs, props.tabGroups, draggable));

// Container refs
const pinnedContainer = ref<HTMLElement | null>(null);
const mainContainer = ref<HTMLElement | null>(null);

// Auto-scroll to active tab when it changes
watch(
  () => props.activeTabPath,
  (path) => {
    if (!path) return;
    const selector = `[data-tab-id="${CSS.escape(path)}"]`;
    const el = pinnedContainer.value?.querySelector(selector) ?? mainContainer.value?.querySelector(selector);
    el?.scrollIntoView({ behavior: 'instant', block: 'nearest', inline: 'nearest' });
  },
  { flush: 'post' },
);

const draggableTabs = computed(() => props.tabs.map(draggable));
const reorder = (fromIndex: number, toIndex: number) => emit('reorder', fromIndex, toIndex);

const bar = ref<HTMLElement | null>(null);
const { onTabKey, tabShortcuts } = useTabKeys({
  tabs: draggableTabs,
  tabGroups: computed(() => props.tabGroups),
  bar,
  nameOf: (path) => {
    const tab = props.tabs.find((tab) => tab.path === path);
    return tab ? getTabLabel(tab) : '';
  },
  onReorder: reorder,
  onClose: (path) => {
    // A tab pinned by itself stays until it is unpinned, and shows no button that closes it
    if (rows.value.pinned.tabs.some((tab) => tab.path === path)) return false;
    emit('close', path);
  },
});

// Drag and drop
const {
  draggedTab,
  dropPosition,
  dragOverGroupId,
  isPinnedContext,
  handleDragStart,
  handleDragOver,
  handleDrop,
  handleDragEnd,
  handleDragLeave,
  handleGroupDragOver,
  handleGroupDragLeave,
  handleGroupDrop,
  getDropIndicatorStyle,
} = useTabDragDrop({
  tabs: draggableTabs,
  tabGroups: computed(() => props.tabGroups),
  pinnedContainer,
  mainContainer,
  onPinTab: (path) => emit('pin-tab', path),
  onUnpinTab: (path) => emit('unpin-tab', path),
  onPinTabAt: (path, targetPath, side) => emit('pin-tab-at', path, targetPath, side),
  onUnpinTabAt: (path, targetPath, side) => emit('unpin-tab-at', path, targetPath, side),
  onAddToGroup: (path, groupId) => emit('add-tab-to-group', path, groupId),
  onAddToGroupAt: (path, groupId, targetPath, side) => emit('add-tab-to-group-at', path, groupId, targetPath, side),
  onRemoveFromGroup: (path) => emit('remove-tab-from-group', path),
  onReorder: reorder,
  onExpandGroup: (groupId) => emit('toggle-group-collapse', groupId),
});

// Terminal tab rename
const renamingTabPath = ref<string | null>(null);

const startTabRename = (tab: OpenFile | TerminalTab | ActionTab | PromptTab) => {
  if (isTerminal(tab)) renamingTabPath.value = tab.path;
};

const finishTabRename = (tab: OpenFile | TerminalTab | ActionTab | PromptTab, name: string) => {
  emit('rename-terminal', tab.path, name);
  renamingTabPath.value = null;
};

// Helper to check if a file is a terminal
const isTerminal = (file: OpenFile | TerminalTab | ActionTab | PromptTab): file is TerminalTab => {
  return 'isTerminal' in file && file.isTerminal === true;
};

// Helper functions
const getFileName = (path: string) => {
  return path.split('/').pop() || path;
};

const getTabLabel = (file: OpenFile | TerminalTab | ActionTab | PromptTab) => {
  if (isTerminal(file)) {
    return file.terminalInfo.customTitle || file.terminalInfo.title;
  }
  if ('isAction' in file) return file.actionEntity.label;
  if ('isPrompt' in file) return file.promptEntity.label;
  if (file.isDiff && file.gitFile) {
    const fileName = getFileName(file.gitFile.path);
    const status = file.gitFile.staged ? 'staged' : 'unstaged';
    return `${fileName} (${status})`;
  }
  return getFileName(file.path);
};

const getTabIcon = (file: OpenFile | TerminalTab | ActionTab | PromptTab) => {
  if (isTerminal(file)) return Terminal;
  if ('isDiff' in file && file.isDiff) return GitCompare;
  if ('isAction' in file && file.isAction) return Play;
  if ('isPrompt' in file && file.isPrompt) return Sparkle;
  return getFileIcon(getFileExtension(file.path));
};

const getFileExtension = (path: string) => {
  const parts = path.split('.');
  return parts.length > 1 ? parts.pop() : '';
};

// Context menu actions
const copyRelativePath = async (tab: OpenFile | TerminalTab | ActionTab | PromptTab) => {
  try {
    let relativePath = tab.path;
    if (props.baseDirectory) {
      const normalizedRoot = props.baseDirectory.replace(/\\/g, '/');
      const normalizedPath = tab.path.replace(/\\/g, '/');
      if (normalizedPath.startsWith(normalizedRoot)) {
        relativePath = normalizedPath.slice(normalizedRoot.length);
        if (relativePath.startsWith('/')) {
          relativePath = relativePath.slice(1);
        }
      }
    }
    await navigator.clipboard.writeText(relativePath);
  } catch (err) {
    console.error('Failed to copy path to clipboard:', err);
  }
};

const revealInExplorer = (tab: OpenFile | TerminalTab | ActionTab | PromptTab) => {
  emit('reveal-in-explorer', tab.path);
};

const pinTab = (tab: OpenFile | TerminalTab | ActionTab | PromptTab) => {
  emit('pin-tab', tab.path);
};

const unpinTab = (tab: OpenFile | TerminalTab | ActionTab | PromptTab) => {
  emit('unpin-tab', tab.path);
};

const createNewGroupWithTab = (tab: OpenFile | TerminalTab | ActionTab | PromptTab) => {
  // Create a new group with this tab
  const groupName = `Group ${props.tabGroups.length + 1}`;
  emit('create-group', groupName, [tab.path]);
};
</script>

<style>
.bg-neutral-850 {
  background-color: rgb(28, 28, 30);
}

/* Custom CSS variables for tab group colors */
:root {
  --color-blue: rgb(59, 130, 246);
  --color-blue-text: rgb(229, 231, 235);

  --color-purple: rgb(147, 51, 234);
  --color-purple-text: rgb(229, 231, 235);

  --color-pink: rgb(219, 39, 119);
  --color-pink-text: rgb(23, 23, 23);

  --color-red: rgb(239, 68, 68);
  --color-red-text: rgb(23, 23, 23);

  --color-orange: rgb(249, 115, 22);
  --color-orange-text: rgb(23, 23, 23);

  --color-yellow: rgb(202, 138, 4);
  --color-yellow-text: rgb(23, 23, 23);

  --color-green: rgb(34, 197, 94);
  --color-green-text: rgb(23, 23, 23);

  --color-teal: rgb(20, 184, 166);
  --color-teal-text: rgb(23, 23, 23);

  --color-gray: rgb(107, 114, 128);
  --color-gray-text: rgb(229, 231, 235);
}

/* Custom horizontal scrollbar for tab containers */
.tab-container::-webkit-scrollbar {
  height: 6px;
}

.tab-container::-webkit-scrollbar-track {
  background: transparent;
}

.tab-container::-webkit-scrollbar-thumb {
  background: rgb(82, 82, 82);
  border-radius: 3px;
}

.tab-container::-webkit-scrollbar-thumb:hover {
  background: rgb(115, 115, 115);
}

/* Firefox scrollbar styling */
.tab-container {
  scrollbar-width: thin;
  scrollbar-color: rgb(82, 82, 82) transparent;
}
</style>
