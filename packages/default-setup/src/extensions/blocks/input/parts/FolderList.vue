<template>
  <ul class="max-h-72 overflow-y-auto rounded-lg border border-line bg-surface p-1">
    <li v-for="({ path, name, color }, index) in folders" :key="index">
      <RowButton :disabled="disabled" @click="$emit('choose', path)">
        <template #icon>
          <span class="flex w-3.5 shrink-0 justify-center" aria-hidden="true">
            <Spinner v-if="sent === path" size="sm" />
            <span v-else class="size-2.5 rounded-full" :style="{ backgroundColor: color }" />
          </span>
        </template>
        <span class="block truncate text-fg">{{ name }}</span>
        <span class="block truncate text-xs text-fg-subtle" :title="path">{{ path }}</span>
      </RowButton>
    </li>
  </ul>
</template>

<script setup lang="ts">
import RowButton from '@apackdev/ui/design/RowButton';
import Spinner from '@apackdev/ui/design/Spinner';

/** The folders of the projects, to choose one with a press */
defineProps<{
  /** Each by the project it is of */
  folders: ReadonlyArray<{ path: string; name: string; color: string }>;
  /** The one that was chosen, while that is on its way */
  sent?: string;
  disabled?: boolean;
}>();
defineEmits<{ choose: [path: string] }>();
</script>
