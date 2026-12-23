<template>
  <div class="max-w-3xl">
    <div class="mb-1 flex items-center gap-1">
      <h2 class="mr-auto text-lg font-semibold text-fg">{{ title }}</h2>
      <slot name="actions" />
      <IconButton :icon="RotateCcw" label="Reset to defaults" @click="reset" />
    </div>
    <p v-if="description" class="mb-5 max-w-prose text-sm text-fg-subtle">{{ description }}</p>
    <template v-if="form">
      <ContributionBoundary
        :pack-id="owner.packId"
        :owner="owner.name"
        area="settings form"
        :current="() => fePacks.settingsForm(target) === form"
      >
        <component :is="form" :settings="stored" @update-setting="update" />
      </ContributionBoundary>
      <div class="mt-6 text-xs" aria-live="polite">
        <p v-if="saveStatus === 'saving'" class="text-fg-subtle">Saving…</p>
        <p v-else-if="saveStatus === 'saved'" class="text-success">Settings saved</p>
        <p v-else-if="saveStatus === 'refused'" class="text-danger">{{ problems.join('; ') }}</p>
      </div>
    </template>
    <SettingsForm v-else :key="resets" :target="target" />
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { RotateCcw } from 'lucide-vue-next';
import { confirm, notify, untypedUseSettings } from '@apackdev/sdk/fe';
import type { SettingUpdate, SettingsTarget } from '@apackdev/sdk/types';
import IconButton from '@apackdev/ui/design/IconButton';
import { fePacks } from '@/runtime/packs';
import ContributionBoundary from '@/views/layout/ContributionBoundary.vue';
import { ownerOf, useSettingsComponents } from '@/views/settings/forms';
import { useSettingsSaveStatus } from '@/views/settings/save';
import SettingsForm from '@/views/settings/SettingsForm.vue';

/** One owner's settings under its name: drawn from what it declares of them, or by the form it brings */
const props = defineProps<{ target: SettingsTarget; title: string; description?: string }>();

const { formOf } = useSettingsComponents();
const form = computed(() => formOf(props.target));
const owner = computed(() => ownerOf(props.target));
const { value: stored } = untypedUseSettings(props.target);

const { saveStatus, problems, updateSettings, resetSettings } = useSettingsSaveStatus();
const update = ({ path, value, condition }: SettingUpdate) => updateSettings({ target: props.target, path, value, condition });

/** How often they were reset. Each time the form is another, without what was written in the one before and not saved */
const resets = ref(0);

async function reset() {
  const { target, title } = props;
  const sure = await confirm({
    title: `Forget your changes to ${title}?`,
    text: 'Its defaults will apply again.',
    action: 'Reset',
    danger: true,
  });
  if (!sure) return;
  const result = await resetSettings(target);
  if (result.status === 'saved') resets.value++;
  else notify({ kind: 'error', title: `Couldn’t reset ${title}`, text: result.problems.join('\n') });
}
</script>
