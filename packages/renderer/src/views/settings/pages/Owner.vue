<template>
  <SettingsPage :title="title" :description="description">
    <template #actions>
      <IconButton
        v-if="ref && hasHelp(ref)"
        :icon="CircleHelp"
        :label="`Help for ${title}`"
        data-testid="feature-help"
        @click="openFeatureHelp(ref)"
      />
      <IconButton v-if="surface" :icon="ExternalLink" :label="`Open ${title}`" @click="untypedOpenSurface(surface.id)" />
      <IconButton :icon="RotateCcw" label="Reset to defaults…" @click="forget" />
    </template>
    <template v-if="form">
      <ContributionBoundary
        :pack-id="owner.packId"
        :owner="owner.name"
        area="settings form"
        :current="() => fePacks.settingsForm(target) === form"
      >
        <component :is="form" :settings="stored" @update-setting="change" />
      </ContributionBoundary>
      <SaveStatus v-bind="save" />
    </template>
    <SettingsForm v-else :key="resets" :target="target" />
  </SettingsPage>
</template>

<script setup lang="ts">
import { computed, shallowRef } from 'vue';
import { CircleHelp, ExternalLink, RotateCcw } from 'lucide-vue-next';
import { confirm, notify, untypedOpenSurface, untypedUseSettings, useShell } from '@apackdev/sdk/fe';
import type { SettingUpdate, SettingsTarget } from '@apackdev/sdk/types';
import IconButton from '@apackdev/ui/design/IconButton';
import { fePacks } from '@/runtime/packs';
import ContributionBoundary from '@/views/layout/ContributionBoundary.vue';
import { useContextualHelp } from '@/views/settings/contextual-help';
import { ownerOf, useSettingsComponents } from '@/views/settings/forms';
import SaveStatus from '@/views/settings/SaveStatus.vue';
import SettingsForm from '@/views/settings/SettingsForm.vue';
import SettingsPage, { type PageHeading } from '@/views/settings/SettingsPage.vue';
import { useSettingsSaves } from '@/views/settings/save';

/** The settings of a feature, or of a pack's group: drawn from what is declared of them, or by the form it brings */
const props = defineProps<PageHeading & { target: SettingsTarget }>();

const { surfaces } = useShell();
const { hasHelp, openFeatureHelp } = useContextualHelp();
const ref = computed(() => (props.target.kind === 'feature' ? props.target.featureRef : undefined));
const surface = computed(() => surfaces.value.find(({ id }) => id === ref.value));

const { formOf } = useSettingsComponents();
const form = computed(() => formOf(props.target));
const owner = computed(() => ownerOf(props.target));
const { value: stored } = untypedUseSettings(props.target);

const { save, update, reset } = useSettingsSaves();
const change = ({ path, value, condition }: SettingUpdate) => update(props.target, path, value, condition);

/** How often they were reset. Each time the form is another, without what was written in the one before and not saved */
const resets = shallowRef(0);

async function forget() {
  const { target, title } = props;
  const sure = await confirm({
    title: `Reset ${title} settings?`,
    text: 'All of these settings go back to their defaults.',
    action: 'Reset',
    danger: true,
  });
  if (!sure) return;
  const result = await reset(target);
  if (result.status === 'saved') resets.value++;
  else notify({ kind: 'error', title: `Couldn’t reset ${title} settings`, text: result.problems.join('\n') });
}
</script>
