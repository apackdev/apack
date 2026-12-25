<template>
  <Disclosure label="Messages" class="overflow-hidden rounded-lg border border-line">
    <template #about>{{ formatCount(ids.length) }}</template>
    <div class="divide-y divide-line border-t border-line">
      <ThreadMessage v-for="id in ids.slice(0, shown)" :id="id" :key="id" />
      <p v-if="ids.length === 0" class="px-3 py-2 text-sm text-fg-subtle">No messages yet</p>
      <div v-if="ids.length > shown" class="py-1 text-center">
        <Button variant="ghost" size="sm" @click="shown += STEP">Show more</Button>
      </div>
    </div>
  </Disclosure>
</template>

<script setup lang="ts">
import { ref } from 'vue';
import Button from '@apackdev/ui/design/Button';
import Disclosure from '@apackdev/ui/design/Disclosure';
import { formatCount } from '@apackdev/ui/format';
import ThreadMessage from './ThreadMessage.vue';

/** What was said in a thread, from the start of it */
defineProps<{ ids: readonly string[] }>();

const STEP = 20;
const shown = ref(STEP);
</script>
