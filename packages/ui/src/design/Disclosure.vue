<template>
  <div class="min-w-0">
    <div class="flex min-w-0 items-center" :class="$slots.beside && 'gap-1 pr-1'">
      <button
        type="button"
        :aria-label="label"
        :aria-describedby="$slots.about && aboutId"
        :aria-expanded="open"
        class="flex min-w-0 flex-1 items-center text-left transition-colors duration-fast"
        :class="
          heading
            ? 'h-7 gap-1 rounded px-1.5 text-xs font-medium text-fg-subtle hover:text-fg'
            : 'h-8 gap-2 px-3 text-sm text-fg hover:bg-hover'
        "
        @click="open = !open"
      >
        <ChevronRight
          :size="heading ? 12 : 14"
          class="shrink-0 transition-transform duration-fast"
          :class="[open && 'rotate-90', heading ? 'order-1' : 'text-fg-subtle']"
          aria-hidden="true"
        />
        <Spinner v-if="busy" size="sm" class="mx-px text-fg-muted" />
        <component :is="icon" v-else-if="icon" :size="14" class="shrink-0 text-fg-muted" aria-hidden="true" />
        <!-- Both grow from nothing, each up to what it needs: the short one is whole, and only two long ones share the row -->
        <span class="max-w-max flex-1 truncate">{{ label }}</span>
        <span
          v-if="$slots.about"
          :id="aboutId"
          class="order-2 ml-auto flex min-w-0 max-w-max flex-1 items-center gap-2 pl-4 text-xs text-fg-muted"
        >
          <slot name="about" />
        </span>
      </button>
      <slot name="beside" />
    </div>
    <slot v-if="open" />
  </div>
</template>

<script setup lang="ts">
import { useId, type Component } from 'vue';
import { ChevronRight } from 'lucide-vue-next';
import Spinner from './Spinner.vue';

/** A row that shows what is under it, and hides it again. What is under it is drawn only while it is open */
defineProps<{
  label: string;
  icon?: Component;
  /** What it stands for is still going on, which a spinner says in place of the icon */
  busy?: boolean;
  /** Drawn as the heading of a part of a panel, and not as one row of several */
  heading?: boolean;
}>();

const open = defineModel<boolean>('open', { default: false });

const aboutId = useId();

defineSlots<{
  default(): unknown;
  /** At the end of the row, and part of it: a count, the last thing that happened */
  about?(): unknown;
  /** After the row, and not part of it: a button that adds one more */
  beside?(): unknown;
}>();
</script>
