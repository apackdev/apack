<template>
  <SettingsPage v-bind="$props">
    <SettingsForm :target="APP" :fields="['appearance', 'hotkeys']" />

    <Section title="Pack content"><PackContentImport /></Section>

    <Section title="On this device" frame="lined">
      <ActionRow
        class="px-4 py-3"
        label="App cache"
        help="What the windows remember of their layout and of what was open. Your data stays."
      >
        <Button :icon="Trash2" @click="clearCache">Clear cache…</Button>
      </ActionRow>
      <ActionRow
        class="px-4 py-3"
        label="Everything in the app"
        help="Deletes what you made in the app, with your API keys and settings. This cannot be undone."
      >
        <Button variant="solid" tone="danger" :loading="state.data.resetting" @click="resetApp">Reset app…</Button>
      </ActionRow>
    </Section>
  </SettingsPage>
</template>

<script setup lang="ts">
import { Trash2 } from 'lucide-vue-next';
import { useHostState } from '@apackdev/host/fe';
import { confirm, notify } from '@apackdev/sdk/fe';
import { errorMessage } from '@apackdev/sdk/utils/pure';
import ActionRow from '@apackdev/ui/design/ActionRow';
import Button from '@apackdev/ui/design/Button';
import Section from '@apackdev/ui/design/Section';
import SettingsForm from '@/views/settings/SettingsForm.vue';
import SettingsPage, { type PageHeading } from '@/views/settings/SettingsPage.vue';
import PackContentImport from './PackContentImport.vue';

defineProps<PageHeading>();

const APP = { kind: 'app' } as const;

const { state, send } = useHostState('settings');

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

async function resetApp() {
  const sure = await confirm({
    title: 'Erase all data and restore the defaults?',
    text: 'Everything you made in the app is deleted, with your API keys and settings. This cannot be undone.',
    action: 'Erase everything',
    danger: true,
  });
  if (sure) send({ type: 'APP.RESET' });
}
</script>
