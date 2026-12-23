<template>
  <SettingsPage v-bind="$props">
    <SettingsForm :target="APP" :fields="['appearance', 'attention', 'hotkeys']" />

    <Section title="Toolbar" help="Which surfaces have a button in it."><ToolbarSurfaces /></Section>

    <Section title="Pack content"><PackContentImport /></Section>

    <Section title="On this device">
      <ActionRow label="App cache" help="What the windows remember of their layout and of what was open. Your data stays.">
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
    text: 'What the windows remember of their layout and of what was open is forgotten. Your data stays.',
    action: 'Clear',
    danger: true,
  });
  if (!sure) return;
  try {
    localStorage.clear();
    notify({ kind: 'success', title: 'App cache cleared', text: 'Restart the app to start from fresh.' });
  } catch (error) {
    notify({ kind: 'error', title: 'Couldn’t clear the app cache', text: errorMessage(error) });
  }
}
</script>
