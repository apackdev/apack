<template>
  <TabStrip
    label="Open threads"
    :tabs="tabs"
    :active="bar?.active"
    :groups="bar?.groups"
    movable
    pinnable
    renamable
    :menu="menuOf"
    :close-shortcut="shortcuts['close-tab']"
    @select="(threadId) => send({ type: 'OPEN_THREAD_CHAT', threadId })"
    @close="(ids) => sendTabs({ type: 'CLOSE_TABS', ids })"
    @rename="(id, name) => bar && rename(bar.threads[id], name)"
    @move="(move) => sendTabs({ type: 'MOVE_TABS', move })"
    @new-group="(threadId) => sendTabs({ type: 'GROUP_TAB', threadId })"
    @change-group="(id, change) => sendTabs({ type: 'CHANGE_TAB_GROUP', id, change })"
    @ungroup="(id) => sendTabs({ type: 'UNGROUP_TABS', id })"
  >
    <template #icon="{ tab }"><StateDot v-if="bar" :state="stateOf(bar.threads[tab.id].state)" /></template>
    <template v-if="$slots.end" #end><slot name="end" /></template>
  </TabStrip>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import type { MenuItem } from '@apackdev/ui/design/Menu';
import TabStrip, { type StripTab } from '@apackdev/ui/design/TabStrip';
import { useFeature, useSettings, useState } from '#generated/fe.ts';
import { nameOf, rename } from '../thread-actions.ts';
import { threadMenu } from '../thread-menu.ts';
import { useThreadStates } from '../thread-states.ts';
import StateDot from './StateDot.vue';

/** The threads that are open as tabs in this window */
defineSlots<{ /** At the end of the row */ end?(): unknown }>();

const { send, child } = useState('threads');
const { state: tabBar, send: sendTabs } = useState(() => child('tabBar'));
const { value: settings } = useSettings('threads');
const stateOf = useThreadStates();
const { shortcuts } = useFeature('threads');

const bar = computed(() => tabBar.value?.data);
/** One that isn't read yet has no name to draw it with */
const tabs = computed(() =>
  (bar.value?.tabs ?? []).flatMap((tab): StripTab[] => {
    const thread = bar.value?.threads[tab.id];
    return thread ? [{ ...tab, name: nameOf(thread) }] : [];
  }),
);

/** The strip's own menu renames, and pins what is in no group. A thread that is pinned by itself leaves its group */
const menuOf = ({ id, group }: StripTab): MenuItem[] =>
  bar.value ? threadMenu([bar.value.threads[id]], settings.value, { pins: group === undefined }) : [];
</script>
