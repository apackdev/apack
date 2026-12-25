<template>
  <TabStrip
    label="Browser tabs"
    :tabs="strip"
    :groups="groups"
    :active="active"
    :menu="menuOf"
    add-label="New tab"
    :add-shortcut="shortcuts['new-tab']"
    :close-shortcut="shortcuts['close-tab']"
    movable
    @select="emit('select', tabId($event))"
    @add="emit('open', {})"
    @close="close"
    @move="move"
    @new-group="group"
    @change-group="changeGroup"
    @ungroup="ungroup"
  >
    <template #icon="{ tab }"><SiteIcon :src="rowOf(tab)?.icon ?? ''" /></template>
    <!-- The tab's menu does the same by keyboard -->
    <template #after="{ tab }">
      <IconButton
        v-if="isHeard(tab)"
        :icon="rowOf(tab)?.isMuted ? VolumeX : Volume2"
        :label="rowOf(tab)?.isMuted ? 'Unmute' : 'Mute'"
        size="sm"
        side="bottom"
        class="-mx-1"
        tabindex="-1"
        aria-hidden="true"
        @click.stop="mute(tab)"
      />
    </template>
  </TabStrip>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { Copy, Volume2, VolumeX } from 'lucide-vue-next';
import { getNextAvailableColor, type BrowserPage } from '@apackdev/sdk/fe';
import IconButton from '@apackdev/ui/design/IconButton';
import type { MenuItem } from '@apackdev/ui/design/Menu';
import TabStrip, { moveTab, type StripGroup, type StripTab, type TabMove } from '@apackdev/ui/design/TabStrip';
import { nextGroupName } from '@apackdev/ui/tabs';
import { ask } from '#generated/events.ts';
import { useFeature } from '#generated/fe.ts';
import type { BrowserGroupId, BrowserWindow } from '../../be/types.ts';
import { tabId, tabName, type Group, type Tab } from '../tabs.ts';
import SiteIcon from './SiteIcon.vue';

const props = defineProps<{
  window: BrowserWindow;
  tabs: readonly Tab[];
  groups: readonly Group[];
  active: Tab['id'] | undefined;
  pages: Readonly<Record<string, Partial<BrowserPage>>>;
}>();

const emit = defineEmits<{
  select: [id: Tab['id']];
  /** A tab is to be opened, which is then up */
  open: [tab: { url?: string; beside?: Tab['id'] }];
}>();

const { shortcuts } = useFeature('browser');

const strip = computed(() =>
  props.tabs.map((tab): StripTab => {
    const { id, url, group } = tab;
    return { id, group, name: tabName(tab), title: url, isBusy: props.pages[id]?.isLoading };
  }),
);
const rowOf = ({ id }: Pick<StripTab, 'id'>) => props.tabs.find((tab) => tab.id === id);
const isHeard = (tab: StripTab) => rowOf(tab)?.isMuted || props.pages[tab.id]?.isAudible;

function menuOf(tab: StripTab): MenuItem[] {
  const { id, url = '', isMuted = false } = rowOf(tab) ?? {};
  return [
    { label: 'Duplicate', icon: Copy, disabled: url === '', run: () => emit('open', { url, beside: id }) },
    { label: isMuted ? 'Unmute' : 'Mute', icon: isMuted ? Volume2 : VolumeX, run: () => mute(tab) },
  ];
}

function mute(tab: StripTab) {
  void ask('browser', 'mute', { id: tabId(tab.id), isMuted: !rowOf(tab)?.isMuted });
}
function close(ids: string[]) {
  void ask('browser', 'close', { ids: ids.map(tabId) });
}
function move(to: TabMove) {
  const tabs = moveTab(props.tabs, to).map(({ id, group }) => ({ id, ...(group && { group }) }));
  void ask('browser', 'arrange', { window: props.window, tabs });
}

const groupId = (id: string) => id as BrowserGroupId;
function group(tab: string) {
  void ask('browser', 'group', { tab: tabId(tab), name: nextGroupName(props.groups), color: getNextAvailableColor(props.groups) });
}
function changeGroup(id: string, changes: Partial<Omit<StripGroup, 'id'>>) {
  void ask('browser', 'changeGroup', { id: groupId(id), changes });
}
function ungroup(id: string) {
  void ask('browser', 'ungroup', { id: groupId(id) });
}
</script>
