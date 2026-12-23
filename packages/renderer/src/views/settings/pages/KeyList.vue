<template>
  <ul v-if="keys.length" class="flex flex-col">
    <li v-for="key in keys" :key="key.id" class="flex h-8 items-center gap-2" :data-testid="`secret-${key.label}`">
      <KeyRound :size="13" class="shrink-0 text-fg-subtle" aria-hidden="true" />
      <span class="truncate text-sm text-fg">{{ key.label }}</span>
      <Badge v-if="isOneUsed && key.selected" tone="accent">In use</Badge>
      <span class="shrink-0 text-xs text-fg-subtle">Added {{ formatDate(key.createdAt) }}</span>
      <div class="ml-auto flex shrink-0 items-center gap-1">
        <Button v-if="isOneUsed && !key.selected" size="sm" variant="ghost" :aria-label="`Use ${key.label}`" @click="emit('use', key)">
          Use
        </Button>
        <Menu align="end" :items="() => actionsFor(key)">
          <IconButton size="sm" :icon="Ellipsis" :label="`What to do with ${key.label}`" />
        </Menu>
      </div>
    </li>
  </ul>
</template>

<script setup lang="ts">
import { Ellipsis, KeyRound } from 'lucide-vue-next';
import type { SecretMetadata } from '@apackdev/sdk/services';
import Badge from '@apackdev/ui/design/Badge';
import Button from '@apackdev/ui/design/Button';
import IconButton from '@apackdev/ui/design/IconButton';
import Menu, { type MenuItem } from '@apackdev/ui/design/Menu';
import { formatDate } from '@apackdev/ui/format';

/** API keys by their names: their values never reach a window */
defineProps<{
  keys: readonly SecretMetadata[];
  /** Whether one of them is the one that calls are made with */
  isOneUsed?: boolean;
}>();
const emit = defineEmits<{
  use: [key: SecretMetadata];
  rename: [key: SecretMetadata];
  replace: [key: SecretMetadata];
  delete: [key: SecretMetadata];
}>();

const actionsFor = (key: SecretMetadata): MenuItem[] => [
  { label: 'Rename…', run: () => emit('rename', key) },
  { label: 'Replace the key…', run: () => emit('replace', key) },
  { separator: true },
  { label: 'Delete…', danger: true, run: () => emit('delete', key) },
];
</script>
