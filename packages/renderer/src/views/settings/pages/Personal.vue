<template>
  <SettingsPage v-bind="$props">
    <SettingsForm :target="APP" :fields="['personal']" :tidy="tidy" />
  </SettingsPage>
</template>

<script setup lang="ts">
import SettingsForm from '@/views/settings/SettingsForm.vue';
import SettingsPage, { type PageHeading } from '@/views/settings/SettingsPage.vue';

defineProps<PageHeading>();

const APP = { kind: 'app' } as const;

/** Ten digits are a phone number, and nine a ZIP code with its extension, as they are written in North America */
function tidy(path: readonly string[], value: unknown): unknown {
  if (typeof value !== 'string') return value;
  const name = path.at(-1);
  if (name === 'phoneNumber') return value.replace(/^\s*\(?([2-9]\d{2})\)?[\s.-]*(\d{3})[\s.-]*(\d{4})\s*$/, '($1) $2-$3');
  if (name === 'postalCode') return value.replace(/^\s*(\d{5})(\d{4})\s*$/, '$1-$2');
  return value;
}
</script>
