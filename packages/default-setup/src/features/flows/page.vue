<template>
  <div class="h-full bg-surface text-base text-fg">
    <!-- It stays while something is open, so its search and what is selected are there when the person comes back -->
    <FlowsHome
      v-show="!open && !ran"
      :section="ran || place.at('runs') ? 'runs' : 'flows'"
      @section="$event === 'runs' ? place.go('runs') : place.home()"
      @open="openFlow"
      @added="openFlow($event, true)"
    >
      <FlowRuns :opened="ran?.id" @open="openRun" />
    </FlowsHome>
    <FlowEditor
      v-if="open"
      :id="open.id"
      :key="open.id"
      :is-new="open.id === added"
      @open="openFlow($event, true)"
      @open-run="openRun"
      @close="place.home()"
    />
    <FlowRun v-if="ran" :id="ran.id" :key="ran.id" @close="place.go('runs')" @open-flow="openFlow" />
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { usePlace } from '@apackdev/sdk/fe';
import FlowEditor from './fe/editor/FlowEditor.vue';
import FlowRun from './fe/FlowRun.vue';
import FlowRuns from './fe/FlowRuns.vue';
import FlowsHome from './fe/FlowsHome.vue';

const place = usePlace<{ Flow: { id: string }; Run: { id: string }; runs: object }>();

const open = computed(() => place.at('Flow'));
const ran = computed(() => place.at('Run'));

/** The flow that was just made, whose name is what a person writes first */
const added = ref<string>();
function openFlow(id: string, isNew = false) {
  added.value = isNew ? id : undefined;
  place.go('Flow', { id });
}
const openRun = (id: string) => place.go('Run', { id });
</script>
