<template>
  <CodeField
    v-if="step.code !== undefined"
    label="Code"
    :value="step.code"
    :libs="libs"
    @update:value="patch(step.id, { code: $event }, 'code')"
  >
    What the code returns is the step's result. It can read <code>params.event</code>, <code>params.steps</code>,
    <code>params.last</code> and <code>params.flow</code>, and do anything an action can.
  </CodeField>
  <template v-else>
    <ScriptChoice kind="action" :scripts="catalog.actions" :model-value="step.action" @update:model-value="choose" />
    <ParamFields v-if="scriptOf(catalog, step)" :step="step" />
  </template>
</template>

<script setup lang="ts">
import type { ActionStep } from '@apackdev/sdk/define';
import { useDslLibs } from '@apackdev/ui/monaco/scripts';
import { scriptOf } from '../../model/catalog.ts';
import { dataTypes } from '../../model/shapes.ts';
import { useEditor } from '../editor/use-editor.ts';
import CodeField from './CodeField.vue';
import ParamFields from './ParamFields.vue';
import ScriptChoice from './ScriptChoice.vue';

/** An action with what it is given, or code of the step's own */
const props = defineProps<{ step: ActionStep }>();

const { document, catalog, patch } = useEditor();

/** Another action, which is handed what this one was: what it doesn't take can be removed below it */
const choose = (action: string | undefined) => patch(props.step.id, { action });

const libs = useDslLibs('script', () =>
  Object.fromEntries(Object.entries(dataTypes(document.value, catalog.value, props.step.id)).map(([name, type]) => [name, { type }])),
);
</script>
