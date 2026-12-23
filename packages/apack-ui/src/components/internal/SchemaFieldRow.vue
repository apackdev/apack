<template>
  <!-- It only listens to what happens in its control -->
  <div role="presentation" class="flex min-w-0" :class="arrangement" @focusout="onLeave" @keydown.enter="onEnter">
    <div class="min-w-0">
      <div class="flex min-h-5 items-center gap-1">
        <component :is="labels ? 'label' : 'span'" :for="labels ? id : undefined" class="text-sm font-medium text-fg">
          <Highlight :text="field.label" :query="query" />
        </component>
        <IconButton v-if="isResettable" class="-my-0.5" :icon="RotateCcw" :label="`Reset ${field.label}`" size="sm" @click="onReset" />
        <!-- Where whoever holds the form saves it, that isn't this field's to say -->
        <span v-if="pause !== undefined" role="status" class="text-xs text-success">{{ isSaved ? 'Saved' : '' }}</span>
      </div>
      <p v-if="field.help" :id="`${id}-help`" class="max-w-prose text-xs text-fg-subtle">
        <Highlight :text="field.help" :query="query" />
      </p>
      <!-- A switch would say it beside itself, in the room that these words have -->
      <p v-if="isSwitch && problemOfAll" :id="`${id}-problem`" class="mt-1 text-xs text-danger">{{ problemOfAll }}</p>
    </div>
    <div ref="control" class="min-w-0" :class="room">
      <SchemaRows
        v-if="field.kind === 'rows' || field.kind === 'record'"
        :field="field"
        :shown="shown as Record<string, unknown>[]"
        :problems="problems"
        :aria-describedby="describedby"
        @change="change"
      />
      <SchemaControl
        v-else
        :id="id"
        :field="field"
        :shown="shown"
        :error="isSwitch ? undefined : problemOfAll"
        :describedby="describedby"
        @change="change"
      />
      <!-- Every other control says it itself, but for a switch, whose words say it -->
      <p v-if="problemOfAll && UNSAID.includes(field.kind)" class="mt-1 text-xs text-danger">{{ problemOfAll }}</p>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, useId, useTemplateRef } from 'vue';
import { RotateCcw } from 'lucide-vue-next';
import type { SettingsWriteResult } from '@apackdev/sdk/types';
import { isEqual } from '@apackdev/sdk/utils/pure';
import Highlight from '../../design/Highlight.vue';
import IconButton from '../../design/IconButton.vue';
import type { SchemaField } from './schema-fields.ts';
import SchemaControl from './SchemaControl.vue';
import SchemaRows from './SchemaRows.vue';
import { useFieldDraft } from './use-field-draft.ts';

type Kind = SchemaField['kind'];
/** Those with more in them than fits beside their name */
const WIDE: readonly Kind[] = ['long-text', 'json', 'names', 'names-to-remove', 'rows', 'record'];
/** Those that have no place of their own for what is wrong with them */
const UNSAID: readonly Kind[] = ['color', 'names-to-remove', 'rows', 'record'];
/** Those a press on whose name goes to them. On a color or a shortcut it would open it, or begin to record */
const LABELLED: readonly Kind[] = ['switch', 'text', 'long-text', 'json', 'number', 'directory', 'names'];

const props = defineProps<{
  field: SchemaField;
  /** What is stored */
  value: unknown;
  /** Stores another, and `undefined` for none */
  store: (value: unknown) => Promise<SettingsWriteResult>;
  /** Makes it what the field starts as again */
  reset?: () => Promise<SettingsWriteResult>;
  /** What its owner finds wrong with what is stored */
  problem?: string;
  /** How many milliseconds typing rests before what is written is stored. Without it each key stores it */
  pause?: number;
  /** Whether the control goes beside its name where there is room */
  isBeside?: boolean;
  query?: string;
}>();

const id = useId();
const labels = computed(() => LABELLED.includes(props.field.kind));

const { shown, problems, isSaved, change, settle, check, goBack } = useFieldDraft({
  field: () => props.field,
  read: () => props.value,
  store: (value) => props.store(value),
  reset: () => props.reset?.(),
  pause: props.pause,
});
const problemOfAll = computed(() => problems.value.find(({ row }) => row === undefined)?.message ?? props.problem);

const isSwitch = computed(() => props.field.kind === 'switch');
const describedby = computed(
  () => [props.field.help && `${id}-help`, isSwitch.value && problemOfAll.value && `${id}-problem`].filter(Boolean).join(' ') || undefined,
);
const goesBeside = computed(() => props.isBeside && !WIDE.includes(props.field.kind));
const arrangement = computed(() => {
  if (isSwitch.value) return 'items-start justify-between gap-6';
  return goesBeside.value ? 'flex-col gap-2 @xl:flex-row @xl:items-start @xl:justify-between @xl:gap-6' : 'flex-col gap-1.5';
});
/**
 * How wide the control may be: one that is written in takes what there is, and the others are as wide as they are. A shortcut
 * has the same room, so that it stays where it is when something is said under it
 */
const room = computed(() => {
  const { field } = props;
  if (isSwitch.value) return 'mt-px shrink-0';
  if (field.kind === 'number' && !field.isSlider) return 'w-32 shrink-0';
  const isFilled = ['text', 'directory', 'number', 'shortcut'].includes(field.kind) || (field.kind === 'choice' && !field.isSegmented);
  if (!goesBeside.value) return undefined;
  return isFilled ? '@xl:w-64 @xl:shrink-0' : '@xl:shrink-0';
});

const isResettable = computed(
  () => props.reset !== undefined && props.field.start !== undefined && !isEqual(props.value, props.field.start),
);
const control = useTemplateRef<HTMLElement>('control');

async function onReset() {
  await goBack();
  await nextTick();
  // The button that was pressed went with what there was to reset
  if (!isResettable.value) control.value?.querySelector<HTMLElement>('input, button, textarea')?.focus();
}

function onLeave({ relatedTarget }: FocusEvent) {
  if (!control.value?.contains(relatedTarget as Node | null)) settle();
}

function onEnter({ target, isComposing }: KeyboardEvent) {
  if (target instanceof HTMLInputElement && !isComposing) settle();
}

defineExpose({ check });
</script>
