<template>
  <article class="min-w-0 space-y-1" :aria-label="`Comment by ${author}`">
    <header class="flex min-h-6 items-center gap-2 text-xs">
      <span class="min-w-0 truncate font-medium text-fg">{{ author }}</span>
      <span class="shrink-0 text-fg-subtle">{{ formatRelativeTime(createdAt, now) }}</span>
      <span v-if="isOwn" class="ml-auto flex shrink-0">
        <IconButton v-if="edit === undefined" :icon="Pencil" label="Edit comment" size="sm" @click="edit = written ?? body" />
        <IconButton :icon="Trash2" label="Delete comment…" tone="danger" size="sm" @click="emit('delete')" />
      </span>
    </header>
    <CommentForm
      v-if="edit !== undefined"
      v-model="edit"
      label="Comment"
      action="Save"
      cancellable
      @submit="emit('save', $event)"
      @cancel="edit = undefined"
    />
    <PRText v-else :text="body" />
  </article>
</template>

<script setup lang="ts">
import { Pencil, Trash2 } from 'lucide-vue-next';
import { useNow } from '@apackdev/ui/composables/useNow';
import IconButton from '@apackdev/ui/design/IconButton';
import { formatRelativeTime } from '@apackdev/ui/format';
import CommentForm from './CommentForm.vue';
import PRText from './PRText.vue';

/** One comment, in the discussion or in a thread of a review */
defineProps<{
  author: string;
  createdAt: string;
  body: string;
  /** As it was written, where that isn't what is shown: its images are shown at addresses that expire */
  written?: string;
  /** The person's own, to change and to delete */
  isOwn: boolean;
}>();
/** What it is being changed to, while it is */
const edit = defineModel<string>('edit');
const emit = defineEmits<{ save: [text: string]; delete: [] }>();

const now = useNow();
</script>
