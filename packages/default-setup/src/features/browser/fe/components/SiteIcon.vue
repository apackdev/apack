<template>
  <img v-if="src && src !== failed" :src="src" alt="" class="h-4 w-4 shrink-0" @error="failed = src" />
  <Globe v-else :size="14" class="mx-px shrink-0 text-fg-subtle" aria-hidden="true" />
</template>

<script setup lang="ts">
import { ref } from 'vue';
import { Globe } from 'lucide-vue-next';

defineProps<{
  /** The address of a site's icon, '' for one without */
  src: string;
}>();

/** The one that couldn't be drawn */
const failed = ref<string>();
</script>
