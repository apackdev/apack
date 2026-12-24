<template>
  <Popover label="Saved code and examples" content-class="w-96 max-h-[60vh] overflow-y-auto p-1">
    <template #trigger><Button :icon="BookOpen" variant="ghost" size="sm">Saved and examples</Button></template>
    <template #default="{ close }">
      <section v-if="saved.length > 0" aria-label="Saved" class="mb-1 border-b border-line pb-1">
        <h3 class="px-2 py-1 text-xs font-medium text-fg-subtle">Saved</h3>
        <div v-for="query in saved" :key="query.id" class="flex items-center gap-1">
          <RowButton @click="(emit('choose', query.code), close())">{{ query.name }}</RowButton>
          <IconButton :icon="Trash2" :label="`Delete ${query.name}…`" tone="danger" size="sm" @click="emit('delete', query)" />
        </div>
      </section>
      <section v-if="examples.length > 0" aria-label="Examples">
        <h3 class="px-2 py-1 text-xs font-medium text-fg-subtle">Examples</h3>
        <RowButton v-for="example in examples" :key="example.title" @click="(emit('choose', example.code), close())">
          <span class="block text-fg">{{ example.title }}</span>
          <span class="block whitespace-normal text-xs">{{ example.text }}</span>
        </RowButton>
      </section>
    </template>
  </Popover>
</template>

<script setup lang="ts">
import { BookOpen, Trash2 } from 'lucide-vue-next';
import type { CodeExample, SavedQuery } from '@apackdev/host/fe';
import Button from '@apackdev/ui/design/Button';
import IconButton from '@apackdev/ui/design/IconButton';
import Popover from '@apackdev/ui/design/Popover';
import RowButton from '@apackdev/ui/design/RowButton';

defineProps<{ saved: readonly SavedQuery[]; examples: readonly CodeExample[] }>();
const emit = defineEmits<{
  /** This code goes into the editor */
  choose: [code: string];
  delete: [query: SavedQuery];
}>();
</script>
