<template>
  <div role="presentation" class="flex flex-col gap-4 p-3" @keydown.esc="onEscape">
    <div class="flex items-center gap-2">
      <component :is="icon" :size="15" class="shrink-0 text-fg-subtle" aria-hidden="true" />
      <TextField
        v-if="step"
        bare
        class="min-w-0 flex-1 text-sm font-medium"
        label="Name of the step"
        hide-label
        :placeholder="stepInWords(catalog, { ...step, label: undefined })"
        :model-value="step.label ?? ''"
        @update:model-value="patch(id, { label: $event || undefined }, 'label')"
      />
      <h3 v-else class="min-w-0 flex-1 truncate text-sm font-medium">What starts it</h3>
      <Menu :items="() => cardMenu(editor, id)" align="end">
        <IconButton :icon="Ellipsis" :label="`What to do with ${nameOf(id)}`" size="sm" />
      </Menu>
    </div>

    <Segmented v-if="run" v-model="side" label="What to see of it" hide-label size="sm" :options="SIDES" />
    <RunResult v-if="run && side === 'result'" :key="run.id" :run="run" />
    <template v-else>
      <Banner v-if="problems.length > 0" tone="warning" inset>
        <ul class="flex flex-col gap-1">
          <li v-for="{ text } in problems" :key="text">{{ text }}</li>
        </ul>
      </Banner>
      <div :ref="(element) => (form = element as HTMLElement | null)" class="flex flex-col gap-4">
        <TriggerForm v-if="trigger" :trigger="trigger" />
        <ActionForm v-else-if="step?.type === 'action'" :step="step" />
        <ModelForm v-else-if="step?.type === 'model'" :step="step" />
        <BranchForm v-else-if="step?.type === 'branch'" :step="step" />
        <RunFlowForm v-else-if="step?.type === 'run-flow'" :step="step" />
        <ParamFields v-else-if="step" :step="step" />
      </div>
      <div v-if="step" class="flex flex-col gap-3 border-t border-line pt-4">
        <Switch
          label="Go on when it fails"
          hint="Its result is then what went wrong, as error"
          :model-value="step.onError === 'continue'"
          @update:model-value="patch(id, { onError: $event ? 'continue' : undefined })"
        />
        <p class="flex items-center gap-1 text-xs text-fg-subtle">
          <span class="min-w-0 flex-1 truncate">Later steps read it at <code class="font-mono">{{ path }}</code></span>
          <CopyButton :text="path" label="Copy where later steps read it" size="sm" />
        </p>
      </div>
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import Banner from '@apackdev/ui/design/Banner';
import CopyButton from '@apackdev/ui/design/CopyButton';
import IconButton from '@apackdev/ui/design/IconButton';
import Menu from '@apackdev/ui/design/Menu';
import Segmented from '@apackdev/ui/design/Segmented';
import Switch from '@apackdev/ui/design/Switch';
import TextField from '@apackdev/ui/design/TextField';
import { Ellipsis } from 'lucide-vue-next';
import { stepInWords } from '../../model/catalog.ts';
import { findStep } from '../../model/document.ts';
import { formatPath } from '../../model/paths.ts';
import ActionForm from '../forms/ActionForm.vue';
import BranchForm from '../forms/BranchForm.vue';
import ModelForm from '../forms/ModelForm.vue';
import ParamFields from '../forms/ParamFields.vue';
import RunFlowForm from '../forms/RunFlowForm.vue';
import TriggerForm from '../forms/TriggerForm.vue';
import { iconOfStep, iconOfTrigger } from '../icons.ts';
import RunResult from '../RunResult.vue';
import { cardMenu } from './card-menu.ts';
import { useEditor } from './use-editor.ts';

/** What is asked about the chosen card, and what became of it in the run that is shown */
const props = defineProps<{ id: string }>();
const side = defineModel<'form' | 'result'>('side', { required: true });

const editor = useEditor();
const { document, catalog, runs, form, nameOf, goTo, patch } = editor;

const SIDES = [
  { value: 'form', label: 'Step' },
  { value: 'result', label: 'Result' },
] as const;

const step = computed(() => findStep(document.value, props.id)?.step);
const trigger = computed(() => document.value.triggers.find(({ id }) => id === props.id));
const icon = computed(() => (step.value ? iconOfStep(step.value) : trigger.value && iconOfTrigger(trigger.value.on)));
const run = computed(() => (step.value ? runs.value?.get(props.id) : undefined));
/** Those about one of its values are said beside that */
const problems = computed(() => (editor.problems.value.get(props.id) ?? []).filter(({ param }) => param === undefined));
const path = computed(() => formatPath(['steps', props.id]));

/** Back to the card, unless something in the form used the key: a list that was open */
function onEscape(event: KeyboardEvent) {
  if (event.defaultPrevented) return;
  event.preventDefault();
  void goTo(props.id);
}
</script>
