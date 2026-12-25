<template>
  <SettingsPage v-bind="$props">
    <SettingsForm :target="APP" :fields="['appearance', 'attention']" />

    <Section title="Toolbar" help="Choose what's in the toolbar."><ToolbarSurfaces /></Section>

    <Section title="Pack content"><PackContentImport /></Section>

    <Section title="On this device">
      <ActionRow
        label="App cache"
        help="Window layouts, what was open, and your recent messages for the Up arrow key. Clearing it doesn't delete your data."
      >
        <Button :icon="Trash2" @click="clearCache">Clear cache…</Button>
      </ActionRow>
    </Section>
  </SettingsPage>
</template>

<script setup lang="ts">
import { Trash2 } from 'lucide-vue-next';
import { confirm, notify } from '@apackdev/sdk/fe';
import { errorMessage } from '@apackdev/sdk/utils/pure';
import ActionRow from '@apackdev/ui/design/ActionRow';
import Button from '@apackdev/ui/design/Button';
import Section from '@apackdev/ui/design/Section';
import SettingsForm from '@/views/settings/SettingsForm.vue';
import SettingsPage, { type PageHeading } from '@/views/settings/SettingsPage.vue';
import PackContentImport from './PackContentImport.vue';
import ToolbarSurfaces from './ToolbarSurfaces.vue';

defineProps<PageHeading>();

const APP = { kind: 'app' } as const;

async function clearCache() {
  const sure = await confirm({
    title: 'Clear the app cache?',
    text: 'apack forgets window layouts, what was open, and your recent messages for the Up arrow key. Your data is kept.',
    action: 'Clear',
    danger: true,
  });
  if (!sure) return;
  try {
    localStorage.clear();
    notify({ kind: 'success', title: 'App cache cleared', text: 'Restart apack for this to take effect.' });
  } catch (error) {
    notify({ kind: 'error', title: "Couldn't clear the app cache", text: errorMessage(error) });
  }
}
</script>
