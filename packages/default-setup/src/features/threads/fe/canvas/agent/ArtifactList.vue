<template>
  <!-- A row of them scrolls with the wheel, which has no other way to go -->
  <nav
    aria-label="Artifacts"
    :class="
      isRow
        ? 'scrollbar-none flex shrink-0 gap-0.5 overflow-x-auto border-b border-line p-1'
        : 'w-64 shrink-0 space-y-0.5 overflow-y-auto border-r border-line p-2'
    "
    @wheel="isRow && scrollAlong($event)"
  >
    <RowButton
      v-for="{ id, type, title, color } in artifacts"
      :key="id"
      :current="id === chosen"
      :title="title"
      :class="isRow && '!w-auto max-w-48 shrink-0'"
      @click="emit('choose', id)"
    >
      <template #icon
        ><component :is="iconOf(type)" :size="14" class="shrink-0" :class="color && COLORS[color]" aria-hidden="true"
      /></template>
      {{ title || 'Untitled' }}
    </RowButton>
  </nav>
</template>

<script setup lang="ts">
import { FileText } from 'lucide-vue-next';
import { getArtifactBinding, useArtifactDeclarations } from '@apackdev/sdk/fe';
import RowButton from '@apackdev/ui/design/RowButton';
import type { ArtifactRow } from '#features/threads/be/artifacts.ts';

/** What was made in a thread, the latest first */
defineProps<{
  artifacts: readonly ArtifactRow[];
  /** The id of the one that is looked at */
  chosen: string | undefined;
  /** Side by side, over what is looked at */
  isRow?: boolean;
}>();
const emit = defineEmits<{ choose: [id: string] }>();

/** The colours whoever makes one can give it */
const COLORS: Record<string, string | undefined> = {
  blue: 'text-tag-1',
  purple: 'text-tag-3',
  emerald: 'text-tag-4',
  red: 'text-tag-5',
  cyan: 'text-tag-6',
  amber: 'text-tag-7',
};

const declarations = useArtifactDeclarations();
function iconOf(type: string) {
  // Read, so that one is drawn anew once the pack that knows its type is there
  void declarations.value;
  return getArtifactBinding(type)?.binding.fe?.icon ?? FileText;
}

function scrollAlong(event: WheelEvent) {
  event.preventDefault();
  (event.currentTarget as Element).scrollLeft += event.deltaY + event.deltaX;
}
</script>
