<template>
  <!-- The message stands at the window's bottom: only above it there is room for what comes while the menu is open -->
  <Menu v-model:open="isOpen" side="top" :items="items">
    <ContextMenu :items="[{ heading }, ...ofNewThreads]" :label="heading" @open="emit('open')">
      <!-- In a narrow chat they all stay there to be pressed, each cut short a little -->
      <Button
        :variant="isWarning ? 'soft' : 'ghost'"
        :tone="isWarning ? 'warning' : 'neutral'"
        class="min-w-0 !shrink !rounded-none !px-2 @md:!px-3"
      >
        <span class="truncate"><slot /></span>
        <ChevronDown :size="14" class="hidden shrink-0 @md:block" aria-hidden="true" />
      </Button>
    </ContextMenu>
  </Menu>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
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

const isOpen = ref(false);
watch(isOpen, () => isOpen.value && emit('open'));

defineExpose({
  /** Opens it for whoever typed its command. What had the keys gets them back as it closes */
  open() {
    isOpen.value = true;
  },
});
</script>
