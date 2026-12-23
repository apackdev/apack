<template>
  <div class="h-full bg-base text-base text-fg">
    <!-- It stays while something is open, so its search and what is selected are there when the person comes back -->
    <FlowsHome
      v-show="!place.at('Run')"
      :section="place.at('runs') ? 'runs' : 'flows'"
      @section="$event === 'runs' ? place.go('runs') : place.home()"
      @open="openFlow"
      @added="openFlow"
    >
      <FlowRuns @open="openRun" />
    </FlowsHome>
    <FlowRun v-if="ran" :id="ran.id" :key="ran.id" @close="place.go('runs')" @open-flow="openFlow" />
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { usePlace } from '@apackdev/sdk/fe';
import FlowRun from './fe/FlowRun.vue';
import FlowRuns from './fe/FlowRuns.vue';
import FlowsHome from './fe/FlowsHome.vue';

const place = usePlace<{ Flow: { id: string }; Run: { id: string }; runs: object }>();

const ran = computed(() => place.at('Run'));

const openFlow = (id: string) => place.go('Flow', { id });
const openRun = (id: string) => place.go('Run', { id });
</script>
