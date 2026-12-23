<template>
  <NewThread v-if="within(threads, 'create')" :key="threads.data.parentThreadId" :parent="threads.data.parentThreadId" />
  <ThreadPage v-else-if="within(threads, 'view')" :key="threads.data.viewedId" :thread-id="threads.data.viewedId" />
</template>

<script setup lang="ts">
import { within } from '@apackdev/state';
import { useState } from '#generated/state-fe.ts';
import NewThread from './detail/NewThread.vue';
import ThreadPage from './detail/ThreadPage.vue';

/** A thread by itself: a new one's form, or the page of one there is */
const { state: threads } = useState('threads');
</script>
