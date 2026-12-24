<template>
  <div v-if="!isThere" class="flex size-full flex-col items-center justify-center">
    <EmptyState v-if="failed" role="alert" :icon="CircleAlert" :title="`Couldn’t load ${what}`" :text="failed.error">
      <Button v-if="canTryAgain" @click="tryAgain">Try again</Button>
      <slot />
    </EmptyState>
    <Spinner v-else size="lg" :label="`Loading ${what}`" class="late my-10 text-fg-subtle" />
  </div>
  <Banner v-else-if="failed" tone="danger" :inset="inset" :class="inset && 'mb-2'">
    Couldn’t load {{ what }} again: {{ failed.error }}
    <template v-if="canTryAgain" #actions><Button size="sm" @click="tryAgain">Try again</Button></template>
  </Banner>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { CircleAlert } from 'lucide-vue-next';
import Banner from './Banner.vue';
import Button from './Button.vue';
import EmptyState from './EmptyState.vue';
import Spinner from './Spinner.vue';

/** What is loaded: a view (`ViewState` of `@apackdev/sdk/fe`), or whatever says as much of itself */
export interface Loading {
  /** What is there of it, `undefined` for nothing. It stays when it can't be loaded again */
  readonly data?: unknown;
  /** Why it could not be loaded */
  readonly error?: string;
  /** Loads it again. Left out where that is not the person's to do, as with a connection that comes back by itself */
  refresh?(): void;
}

/**
 * How the loading of something stands. It takes the place of what is loaded until that is there, or where it can't be; it is a
 * line over it once it can't be loaded again, and what is there stays; and it is nothing while all is well
 */
const { of } = defineProps<{
  /** Where several are needed, all of them. Left out for what can't fail, which has this in its place for as long as it loads */
  of?: Loading | readonly Loading[];
  /** Its name, as in a sentence: `the log` */
  what: string;
  /** It stands among other things on a page, and not from edge to edge: the line is a box then */
  inset?: boolean;
}>();

defineSlots<{
  /** What can be done about what isn't there besides trying again: a button or two */
  default?(): unknown;
}>();

const all = computed(() => [of ?? []].flat());
const isThere = computed(() => all.value.length > 0 && all.value.every(({ data }) => data !== undefined));
const failures = computed(() => all.value.filter(({ error }) => error !== undefined));
const failed = computed(() => failures.value[0]);
const canTryAgain = computed(() => failures.value.some(({ refresh }) => refresh));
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
