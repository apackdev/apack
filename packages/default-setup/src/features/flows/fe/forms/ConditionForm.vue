<template>
  <div class="flex min-w-0 flex-col gap-2">
    <Segmented :model-value="kind" :label="`When ${name} is taken`" hide-label size="sm" :options="KINDS" @update:model-value="turnInto" />
    <CodeField
      v-if="'code' in when"
      :label="`When ${name} is taken`"
      :value="when.code"
      :libs="libs"
      is-short
      @update:value="emit('change', { code: $event }, 'code')"
    >
      One expression that is true or false, of <code>event</code>, <code>steps</code>, <code>last</code> and <code>flow</code>.
    </CodeField>
    <template v-else>
      <div v-for="(comparison, index) in comparisons" :key="index" class="flex min-w-0 flex-col gap-1.5">
        <p v-if="index > 0" class="text-xs text-fg-subtle">{{ kind === 'all' ? 'and' : 'or' }}</p>
        <div class="flex min-w-0 items-start gap-1">
          <PathField
            class="min-w-0 flex-1"
            label="What is compared"
            hide-label
            size="sm"
            :model-value="comparison.path"
            @update:model-value="write(index, { path: $event })"
          />
          <IconButton v-if="comparisons.length > 1" :icon="X" label="Remove this comparison" size="sm" @click="drop(index)" />
        </div>
        <Select
          label="How it compares"
          hide-label
          size="sm"
          :options="WORDS"
          :model-value="comparison.op"
          @update:model-value="write(index, { op: $event })"
        />
        <ComparedValue
          v-if="!COMPARISON_WORDS[comparison.op].alone"
          :value="comparison.value"
          :schema="schemaAt(comparison)"
          @change="write(index, { value: $event }, `value ${index}`)"
        />
      </div>
      <Button size="sm" variant="ghost" :icon="Plus" class="self-start" @click="emit('change', build([...comparisons, NEW_COMPARISON]))">
        {{ kind === 'all' ? 'And also' : 'Or else' }}
      </Button>
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { COMPARISONS, type FlowComparison, type FlowCondition } from '@apackdev/sdk/define';
import Button from '@apackdev/ui/design/Button';
import IconButton from '@apackdev/ui/design/IconButton';
import Segmented from '@apackdev/ui/design/Segmented';
import Select from '@apackdev/ui/design/Select';
import type { ScriptLibs } from '@apackdev/ui/monaco/scripts';
import { Plus, X } from 'lucide-vue-next';
import { COMPARISON_WORDS } from '../../model/comparisons.ts';
import { dataTypes, findPath } from '../../model/shapes.ts';
import { NEW_COMPARISON } from '../editor/step-options.ts';
import { useEditor } from '../editor/use-editor.ts';
import CodeField from './CodeField.vue';
import ComparedValue from './ComparedValue.vue';
import PathField from './PathField.vue';

/** When a branch is taken: comparisons, or an expression */
const props = defineProps<{ when: FlowCondition; /** The branch, for a screen reader */ name: string }>();
const emit = defineEmits<{
  /** `of` is what was changed, for edits of the same to be undone as one */ change: [when: FlowCondition, of?: string];
}>();

const { document, catalog, paths, chosen } = useEditor();

const KINDS = [
  { value: 'all', label: 'All of these' },
  { value: 'any', label: 'Any of these' },
  { value: 'code', label: 'Code' },
] as const;
type Kind = (typeof KINDS)[number]['value'];
const WORDS = COMPARISONS.map((value) => ({ value, label: COMPARISON_WORDS[value].label }));

const kind = computed((): Kind => ('code' in props.when ? 'code' : 'all' in props.when ? 'all' : 'any'));
const comparisons = computed((): FlowComparison[] => {
  const { when } = props;
  return 'code' in when ? [] : 'all' in when ? when.all : when.any;
});
const build = (next: FlowComparison[], as = kind.value): FlowCondition => (as === 'any' ? { any: next } : { all: next });

const turnInto = (next: Kind) =>
  emit('change', next === 'code' ? { code: '' } : build(comparisons.value.length > 0 ? comparisons.value : [NEW_COMPARISON], next));

function write(index: number, changes: Partial<FlowComparison>, of?: string) {
  const { path, op, value } = { ...comparisons.value[index]!, ...changes };
  const isAlone = COMPARISON_WORDS[op].alone || value === undefined || value === '';
  emit('change', build(comparisons.value.with(index, { path, op, ...(!isAlone && { value }) })), of);
}
const drop = (index: number) => emit('change', build(comparisons.value.toSpliced(index, 1)));

/** What is known of what a value is compared with. What a text contains is a text, whatever the text is */
const schemaAt = ({ path, op }: FlowComparison) =>
  op === 'equals' || op === 'not-equals' ? findPath(paths.value, path.trim())?.schema : undefined;

const libs = computed((): ScriptLibs => {
  const types = Object.entries(dataTypes(document.value, catalog.value, chosen.value!));
  return { scope: ['export {};', 'declare global {', ...types.map(([name, type]) => `  const ${name}: ${type};`), '}'].join('\n') };
});
</script>
