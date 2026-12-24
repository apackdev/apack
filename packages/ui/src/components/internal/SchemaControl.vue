<template>
  <Switch v-if="field.kind === 'switch'" v-bind="given" :model-value="shown === true" @update:model-value="choose" />
  <Segmented
    v-else-if="field.kind === 'choice' && field.isSegmented"
    v-bind="given"
    :model-value="shown as Choice['value']"
    :options="field.choices"
    @update:model-value="choose"
  />
  <Select
    v-else-if="field.kind === 'choice'"
    v-bind="given"
    :model-value="shown as Choice['value']"
    :options="field.choices"
    :searchable="field.choices.length > SEARCHED_FROM"
    @update:model-value="choose"
  />
  <Slider
    v-else-if="field.kind === 'number' && field.isSlider"
    v-bind="given"
    :model-value="shown as number"
    :min="field.min!"
    :max="field.max!"
    :step="field.step"
    :unit="field.unit"
    @update:model-value="type"
  />
  <NumberField
    v-else-if="field.kind === 'number'"
    v-bind="given"
    :model-value="shown as MaybeNumber"
    :min="field.min"
    :max="field.max"
    :step="field.step"
    :unit="field.unit"
    :placeholder="placeholder"
    @update:model-value="type"
  />
  <ColorPicker
    v-else-if="field.kind === 'color'"
    :id="id"
    :label="field.label"
    :aria-describedby="describedby"
    :model-value="shown as MaybeText"
    :allow-clear="field.none !== undefined"
    @update:model-value="choose"
  />
  <DirectoryField
    v-else-if="field.kind === 'directory'"
    v-bind="given"
    :model-value="shown as MaybeText"
    :none-label="field.none && (field.placeholder ?? 'None')"
    @update:model-value="choose"
  />
  <ShortcutField
    v-else-if="field.kind === 'shortcut'"
    v-bind="given"
    :model-value="shown as MaybeShortcut"
    :clearable="field.none !== undefined"
    @update:model-value="choose"
  />
  <TagField
    v-else-if="field.kind === 'names'"
    v-bind="given"
    :model-value="shown as string[]"
    :options="field.offered.map((name) => ({ name }))"
    :allow-new="field.takesOthers"
    :placeholder="field.placeholder"
    @update:model-value="choose"
  />
  <TextArea
    v-else-if="field.kind === 'long-text' || field.kind === 'json'"
    v-bind="given"
    :model-value="shown as string"
    :mono="field.kind === 'json'"
    :placeholder="placeholder"
    @update:model-value="type"
  />
  <Select
    v-else-if="offered"
    v-bind="given"
    :model-value="shown as string"
    :options="texts"
    searchable
    :other="written"
    :placeholder="placeholder"
    @update:model-value="choose"
  />
  <TextField v-else v-bind="given" :model-value="shown as string" :placeholder="placeholder" @update:model-value="type" />
</template>

<script setup lang="ts">
import { computed } from 'vue';
import type { Shortcut } from '@apackdev/sdk/utils/pure';
import ColorPicker from '../../design/ColorPicker.vue';
import DirectoryField from '../../design/DirectoryField.vue';
import NumberField from '../../design/NumberField.vue';
import Segmented from '../../design/Segmented.vue';
import Select, { type SelectOption } from '../../design/Select.vue';
import ShortcutField from '../../design/ShortcutField.vue';
import Slider from '../../design/Slider.vue';
import Switch from '../../design/Switch.vue';
import TagField from '../../design/TagField.vue';
import TextArea from '../../design/TextArea.vue';
import TextField from '../../design/TextField.vue';
import type { Choice, ControlField } from './schema-fields.ts';
import type { ChangeKind } from './use-field-draft.ts';

/** From how many choices on they are too many to find one at a glance */
const SEARCHED_FROM = 12;

// Named, since the linter takes a `|` in a template for one of the filters Vue once had
type MaybeText = string | null | undefined;
type MaybeNumber = number | undefined;
type MaybeShortcut = Shortcut | null | undefined;

const props = defineProps<{
  field: ControlField;
  shown: unknown;
  id?: string;
  error?: string;
  /** What says more about it, by id */
  describedby?: string;
  /** Whether nothing beside it says what it is, as in a line of them: a blank one says so itself */
  isNamedInside?: boolean;
}>();

const emit = defineEmits<{ change: [shown: unknown, kind: ChangeKind] }>();
const choose = (shown: unknown) => emit('change', shown, 'chosen');
const type = (shown: unknown) => emit('change', shown, 'typed');

const given = computed(() => ({
  'id': props.id,
  'label': props.field.label,
  'hideLabel': true,
  'error': props.error,
  'aria-describedby': props.describedby,
}));

/** What a text can be chosen from, where its schema names any */
const offered = computed(() => (props.field.kind === 'text' ? props.field.offered : undefined));

/** That, after what is there now where it is none of them. First comes none, where there may be none */
const texts = computed((): SelectOption<string>[] => {
  const now = props.shown as string;
  const none = props.field.none ? [{ value: '', label: placeholder.value ?? 'None' }] : [];
  const there = offered.value ?? [];
  const all = now === '' || there.includes(now) ? there : [now, ...there];
  return [...none, ...all.map((text) => ({ value: text, label: text }))];
});

/** The words of a search as the text itself, unless they are one of those offered */
const written = (words: string): SelectOption<string> | undefined =>
  words && !offered.value?.includes(words) ? { value: words, label: words } : undefined;

const placeholder = computed(() => {
  const own = 'placeholder' in props.field ? props.field.placeholder : undefined;
  return own ?? (props.isNamedInside ? props.field.label : undefined);
});
</script>
