<template>
  <Menu :items="items" @update:open="(isOpen) => isOpen && emit('open')">
    <ContextMenu :items="[{ heading }, ...ofNewThreads]" :label="heading" @open="emit('open')">
      <Button :variant="isWarning ? 'soft' : 'ghost'" :tone="isWarning ? 'warning' : 'neutral'" class="min-w-0 !rounded-none">
        <span class="truncate"><slot /></span>
        <ChevronDown :size="14" class="shrink-0" aria-hidden="true" />
      </Button>
    </ContextMenu>
  </Menu>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { ChevronDown } from 'lucide-vue-next';
import Button from '@apackdev/ui/design/Button';
import ContextMenu from '@apackdev/ui/design/ContextMenu';
import Menu, { type MenuItem } from '@apackdev/ui/design/Menu';

/** One of the things that are chosen under a message, which its button says. A right click says what new threads start with */
const { of } = defineProps<{
  /** What is chosen, such as “Mode” */
  of: string;
  items: readonly MenuItem[];
  ofNewThreads: readonly MenuItem[];
  /** What is chosen now is to be seen to be dangerous */
  isWarning?: boolean;
}>();
/** Either of its menus opens */
const emit = defineEmits<{ open: [] }>();
defineSlots<{ default(): unknown }>();

const heading = computed(() => `${of} for new threads`);
</script>
