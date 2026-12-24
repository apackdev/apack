<template>
  <div class="@container flex h-full bg-surface text-fg">
    <SettingsNav :groups="groups" :selected="isSearching ? undefined : page.id" :query="data.query" @open="open" @search="search" />
    <div
      :key="isSearching ? undefined : page.id"
      class="min-w-0 flex-1 overflow-y-auto p-6 @5xl:px-10 @5xl:py-8"
      :data-settings-page="isSearching ? undefined : page.id"
    >
      <SettingsSearch v-if="isSearching" :query="data.query" :pages="pages" @open="open" />
      <component
        :is="page.page"
        v-else-if="page.standsAlone || isReady"
        :title="page.title"
        :description="page.description"
        v-bind="page.props"
      />
      <LoadState
        v-else
        :of="{ error: status === 'disconnected' ? `apack isn't connected to its backend.` : undefined }"
        what="the settings"
      />
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { useHostState } from '@apackdev/host/fe';
import { useSettingsStatus } from '@apackdev/sdk/fe';
import LoadState from '@apackdev/ui/design/LoadState';
import { useSettingsPages } from './page-list.ts';
import SettingsNav from './SettingsNav.vue';
import SettingsSearch from './SettingsSearch.vue';

/** The Settings surface: the list of its pages, and the one that is open or what a search finds */
const status = useSettingsStatus();
const isReady = computed(() => status.value === 'ready' || status.value === 'replacing');

const { state, send } = useHostState('settings');
const data = computed(() => state.value.data);
const isSearching = computed(() => data.value.query.trim() !== '');

const { groups, pages } = useSettingsPages();
/** One whose pack is gone, or not there yet, is none */
const page = computed(() => pages.value.find(({ id }) => id === data.value.page) ?? pages.value[0]);

const open = (page: string) => send({ type: 'PAGE.OPEN', page });
const search = (query: string) => send({ type: 'SEARCH', query });
</script>
