<template>
  <Menu v-model:open="isOpen" :items="kinds">
    <Button variant="ghost" class="!px-2" :aria-label="`Text style: ${current}`">
      {{ current }}
      <ChevronDown :size="12" class="shrink-0 text-fg-subtle" aria-hidden="true" />
    </Button>
  </Menu>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import type { Editor } from '@tiptap/vue-3';
import { ChevronDown } from 'lucide-vue-next';
import Button from '../../../design/Button.vue';
import Menu, { type MenuAction } from '../../../design/Menu.vue';
import { BLOCK_KINDS } from '../internal/block-kinds.ts';
import { onEditor } from '../internal/on-editor.ts';

const props = defineProps<{ editor: Editor }>();

const isOpen = ref(false);
// What it is about has changed, by typing over it say, and the bar it is in may be gone
onEditor(props.editor, 'selectionUpdate', () => (isOpen.value = false));

const kinds = computed((): MenuAction[] =>
  BLOCK_KINDS.map(({ label, icon, isActive, command }) => ({
    label,
    icon,
    checked: isActive(props.editor),
    run: () => command(props.editor),
  })),
);

/** Of text that is of several kinds none is the one it has */
const current = computed(() => kinds.value.find(({ checked }) => checked)?.label ?? 'Multiple');
</script>
