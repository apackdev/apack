<template>
  <!-- A row of them scrolls with the wheel, which has no other way to go -->
  <nav
    ref="list"
    aria-label="Artifacts"
    :class="
      isRow
        ? 'scrollbar-none flex shrink-0 gap-0.5 overflow-x-auto border-b border-line p-1'
        : 'w-64 shrink-0 space-y-0.5 overflow-y-auto border-r border-line p-2'
    "
    @wheel="isRow && scrollAlong($event)"
  >
    <RowButton v-if="hasSession" :current="chosen === SESSION" :class="isRow && '!w-auto shrink-0'" @click="emit('showSession')">
      <template #icon><Bot :size="14" class="shrink-0" aria-hidden="true" /></template>
      Session
    </RowButton>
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
import { onMounted, useTemplateRef, watch } from 'vue';
import { Bot, FileText } from 'lucide-vue-next';
import { getArtifactBinding, useArtifactDeclarations } from '@apackdev/sdk/fe';
import RowButton from '@apackdev/ui/design/RowButton';
import type { ArtifactRow } from '#features/threads/be/artifacts.ts';
import { SESSION } from '../../state/tab-bar.ts';

/** The thread's session with its agent, and what was made in the thread, the latest first */
const props = defineProps<{
  artifacts: readonly ArtifactRow[];
  /** Whether there is a session to look at */
  hasSession: boolean;
  /** The id of the one that is looked at, or `SESSION` */
  chosen: string | undefined;
  /** Side by side, over what is looked at */
  isRow?: boolean;
}>();
const emit = defineEmits<{ choose: [id: string]; showSession: [] }>();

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

const list = useTemplateRef<HTMLElement>('list');
const showChosen = () => list.value?.querySelector('[aria-current="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
onMounted(showChosen);
watch(() => props.chosen, showChosen, { flush: 'post' });

function scrollAlong(event: WheelEvent) {
  event.preventDefault();
  (event.currentTarget as Element).scrollLeft += event.deltaY + event.deltaX;
}
</script>
