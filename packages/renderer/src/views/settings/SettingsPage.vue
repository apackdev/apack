<template>
  <section :aria-labelledby="id" class="flex min-w-0 flex-col" :class="fill ? 'h-full' : 'max-w-3xl'">
    <div class="flex min-h-7 min-w-0 items-center gap-1">
      <h2 :id="id" class="mr-auto shrink-0 text-lg font-semibold text-fg">{{ title }}</h2>
      <slot name="actions" />
    </div>
    <p v-if="description" class="mt-1 max-w-prose text-sm text-fg-subtle">{{ description }}</p>
    <div class="mt-5 flex min-h-0 min-w-0 flex-1 flex-col gap-6"><slot /></div>
  </section>
</template>

<script lang="ts">
/** What the list of pages calls a page, which is what the page is headed with */
export interface PageHeading {
  title: string;
  description?: string;
}
</script>

<script setup lang="ts">
import { useId } from 'vue';

/** One page of Settings: what it is called, what it is for, and its parts under each other */
defineProps<
  PageHeading & {
    /** For one thing that takes all the room there is, such as an editor */
    fill?: boolean;
  }
>();

defineSlots<{ default?(): unknown; /** What can be done to all of it, beside its title */ actions?(): unknown }>();

const id = useId();
</script>
