<template>
  <Popover label="Saved code and examples" content-class="w-96 max-h-[60vh] overflow-y-auto p-1">
    <template #trigger><Button :icon="BookOpen" variant="ghost" size="sm">Saved and examples</Button></template>
    <template #default="{ close }">
      <section v-if="saved.length > 0" aria-label="Saved" class="mb-1 border-b border-line pb-1">
        <h3 class="px-2 py-1 text-xs font-medium text-fg-subtle">Saved</h3>
        <div v-for="query in saved" :key="query.id" class="flex items-center gap-1">
          <button type="button" :class="ROW" @click="(emit('choose', query.code), close())">
            <span class="block truncate">{{ query.name }}</span>
          </button>
          <IconButton :icon="Trash2" :label="`Delete ${query.name}`" tone="danger" size="sm" @click="emit('delete', query)" />
        </div>
      </section>
      <section aria-label="Examples">
        <h3 class="px-2 py-1 text-xs font-medium text-fg-subtle">Examples</h3>
        <button
          v-for="example in examples"
          :key="example.title"
          type="button"
          :class="ROW"
          @click="(emit('choose', example.code), close())"
        >
          <span class="block">{{ example.title }}</span>
          <span class="block text-xs text-fg-muted">{{ example.text }}</span>
        </button>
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

defineProps<{ saved: readonly SavedQuery[]; examples: readonly CodeExample[] }>();
const emit = defineEmits<{
  /** This code goes into the editor */
  choose: [code: string];
  delete: [query: SavedQuery];
}>();

const ROW = 'w-full min-w-0 rounded px-2 py-1 text-left text-sm hover:bg-hover';
</script>
