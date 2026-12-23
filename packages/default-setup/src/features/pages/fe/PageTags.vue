<template>
  <div ref="frame" role="presentation" class="flex min-w-0 flex-wrap items-center gap-1" @focusout="onLeave" @keydown.esc="onEscape">
    <TagField
      v-if="isOpen"
      ref="field"
      label="Tags"
      hide-label
      allow-new
      class="w-80"
      placeholder="A tag it has, or a new one"
      :model-value="tags"
      :options="options"
      @update:model-value="emit('change', $event)"
    />
    <template v-else>
      <Badge v-for="name in tags" :key="name" :color="colorOf(name)">{{ name }}</Badge>
      <Button v-if="!disabled" variant="ghost" size="sm" :icon="Tag" :class="tags.length === 0 && '-ml-2'" @click="edit">
        {{ tags.length > 0 ? 'Tags' : 'Add a tag' }}
      </Button>
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, ref, useTemplateRef } from 'vue';
import { Tag } from 'lucide-vue-next';
import Badge from '@apackdev/ui/design/Badge';
import Button from '@apackdev/ui/design/Button';
import TagField from '@apackdev/ui/design/TagField';
import { usePages } from './pages.ts';

defineProps<{ tags: readonly string[]; disabled?: boolean }>();
const emit = defineEmits<{ change: [tags: string[]] }>();

const { settings, tagsInUse } = usePages();
const colorOf = (name: string) => settings.tags.find((tag) => tag.name === name)?.color;
/** Those with a colour, then those other pages have */
const options = computed(() => {
  const others = tagsInUse.value.filter(({ name }) => !settings.tags.some((tag) => tag.name === name));
  return [...settings.tags, ...others.map(({ name }) => ({ name }))];
});

const isOpen = ref(false);
const frame = useTemplateRef('frame');
const field = useTemplateRef<{ focus(): void }>('field');
async function edit() {
  isOpen.value = true;
  await nextTick();
  field.value?.focus();
}

function onLeave({ relatedTarget }: FocusEvent) {
  // Nothing takes the focus while one is pressed in the list, or while another window is in front
  if (relatedTarget && !frame.value?.contains(relatedTarget as Node)) isOpen.value = false;
}
function onEscape(event: KeyboardEvent) {
  // The first one closes the list
  if (event.defaultPrevented) return;
  isOpen.value = false;
}
</script>
