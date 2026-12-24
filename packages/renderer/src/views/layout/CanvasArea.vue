<template>
  <!-- `min-h-0`: sized by its content, it would have a long list laid out twice for each letter typed beside it -->
  <section :aria-label="label" class="relative flex h-full min-h-0 flex-grow flex-col border-b border-line bg-surface">
    <SurfaceHeader
      :breadcrumbs="breadcrumbs"
      :menu-items="menuItems"
      :header-class="headerClass"
      @crumb-click="(target, info) => emit('crumbClick', target, info)"
      @menu-action="emit('menuAction', $event)"
    />
    <div v-if="!headerOnly" class="w-full flex-1 overflow-y-auto"><slot /></div>
  </section>
</template>

<script setup lang="ts">
import type { BreadcrumbItem } from '@apackdev/host/fe';
import type { ContextMenuItem } from '@apackdev/sdk/fe';
import SurfaceHeader, { type HeaderMenuItem } from './SurfaceHeader.vue';

defineProps<{
  label: string;
  breadcrumbs?: readonly BreadcrumbItem[];
  menuItems?: readonly HeaderMenuItem[];
  headerClass?: string;
  /** Only its header is drawn, the chat having the rest of the window */
  headerOnly?: boolean;
}>();
const emit = defineEmits<{ crumbClick: [target: string, info?: unknown]; menuAction: [event: ContextMenuItem['event']] }>();
</script>
