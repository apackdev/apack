<template>
  <div class="flex h-full flex-col items-center justify-center">
    <EmptyState v-if="failed" role="alert" :icon="CircleAlert" :title="`Couldn’t load ${what}`" :text="failed.error">
      <Button v-if="failures.some(({ refresh }) => refresh)" @click="tryAgain">Try again</Button>
      <slot />
    </EmptyState>
    <Spinner v-else size="lg" :label="`Loading ${what}`" class="late my-10 text-fg-subtle" />
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { CircleAlert } from 'lucide-vue-next';
import Button from './Button.vue';
import EmptyState from './EmptyState.vue';
import Spinner from './Spinner.vue';

/** What is loaded: a view (`ViewState` of `@apackdev/sdk/fe`), or whatever says as much of itself */
export interface Loading {
  /** Why it could not be loaded */
  readonly error?: string;
  /** Loads it again. Left out where that is not the person's to do, as with a connection that comes back by itself */
  refresh?(): void;
}

/** In the place of what is loaded, until it is there or where it can't be */
const { of } = defineProps<{
  /** Where several are needed, all of them. Left out for what can't fail */
  of?: Loading | readonly Loading[];
  /** Its name, as in a sentence: `the log` */
  what: string;
}>();

defineSlots<{ /** What can be done about it besides trying again: a button or two */ default?(): unknown }>();

const failures = computed(() => [of ?? []].flat().filter(({ error }) => error !== undefined));
const failed = computed(() => failures.value[0]);
const tryAgain = () => failures.value.forEach((one) => one.refresh?.());
</script>

<style scoped>
/* Most of what is loaded is there in a moment, and nothing flashes up for it */
.late {
  animation: appear 0s 300ms backwards;
}
@keyframes appear {
  from {
    visibility: hidden;
  }
}
</style>
