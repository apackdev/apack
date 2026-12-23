<template>
  <SettingsPage v-bind="$props">
    <template #actions><IconButton :icon="RotateCcw" label="Reset every shortcut" @click="forget" /></template>
    <SearchBox v-model="query" label="Search commands and keys" />
    <ShortcutForm :query="query" />
  </SettingsPage>
</template>

<script setup lang="ts">
import { ref } from 'vue';
import { RotateCcw } from 'lucide-vue-next';
import { confirm, notify, untypedUseSettings } from '@apackdev/sdk/fe';
import IconButton from '@apackdev/ui/design/IconButton';
import SearchBox from '@apackdev/ui/design/SearchBox';
import SettingsPage, { type PageHeading } from '@/views/settings/SettingsPage.vue';
import ShortcutForm from './ShortcutForm.vue';

/** What can be done with the keyboard, and by which keys */
defineProps<PageHeading>();

const query = ref('');
const { reset } = untypedUseSettings({ kind: 'app' });

async function forget() {
  const sure = await confirm({
    title: 'Forget your changes to the shortcuts?',
    text: 'Every command will have the keys again that it starts with.',
    action: 'Reset',
    danger: true,
  });
  if (!sure) return;
  const result = await reset(['shortcuts']);
  if (result.status === 'refused') notify({ kind: 'error', title: 'Couldn’t reset the shortcuts', text: result.problems.join('\n') });
}
</script>
