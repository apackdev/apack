<template>
  <form class="space-y-3" @submit.prevent="submit">
    <template v-for="field in request.fields" :key="field.id">
      <Select
        v-if="field.options"
        :label="field.label"
        :hint="hintOf(field)"
        :options="optionsOf(field)"
        :model-value="valueOf(field)"
        :disabled="sending !== undefined"
        @update:model-value="heldFor(field)[field.id] = $event"
      />
      <TextField
        v-else
        :label="field.label"
        :hint="hintOf(field)"
        :type="field.secret ? 'password' : 'text'"
        autocomplete="off"
        :aria-required="field.required"
        :model-value="valueOf(field)"
        :disabled="sending !== undefined"
        @update:model-value="heldFor(field)[field.id] = $event"
      />
    </template>
    <div class="flex flex-wrap gap-2">
      <Button
        type="submit"
        variant="solid"
        tone="accent"
        :loading="typeof sending === 'object'"
        :disabled="sending === 'nothing' || !isComplete"
        >Send</Button
      >
      <DeclineButton :sending="sending" @click="$emit('decline')" />
    </div>
  </form>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { useSurfaceDraft } from '@apackdev/sdk/fe';
import Button from '@apackdev/ui/design/Button';
import Select from '@apackdev/ui/design/Select';
import TextField from '@apackdev/ui/design/TextField';
import { ref as featureRef } from '#generated/ref.ts';
import type { InputField, InputRequest, RequestAnswer } from '#features/agents/be/types.ts';
import type { Sending } from './answering.ts';
import DeclineButton from './DeclineButton.vue';

/** Values an agent needs typed in, or chosen */
const { request, blockId, sending } = defineProps<{ request: InputRequest; blockId: string; sending?: Sending }>();
const emit = defineEmits<{ answer: [answer: Extract<RequestAnswer, { kind: 'input' }>]; decline: [] }>();

const drafts = useSurfaceDraft<Record<string, string>>(featureRef('threads'), `request:${blockId}:values`, {});
/** A secret is held by this form alone, and is gone with it */
const secrets = ref<Record<string, string>>({});

const heldFor = (field: InputField) => (field.secret ? secrets.value : drafts.value);
const valueOf = (field: InputField) => heldFor(field)[field.id] ?? '';
const isComplete = computed(() => request.fields.every((field) => !field.required || valueOf(field).trim() !== ''));

const hintOf = ({ description, required }: InputField) => [description, required && 'Required'].filter(Boolean).join(' · ') || undefined;

const optionsOf = ({ options = [], required }: InputField) => [
  ...(required ? [] : [{ value: '', label: 'None' }]),
  ...options.map(({ id, label }) => ({ value: id, label })),
];

function submit() {
  if (sending || !isComplete.value) return;
  const values = request.fields.map((field) => [field.id, valueOf(field)] as const).filter(([, value]) => value !== '');
  emit('answer', { kind: 'input', values: Object.fromEntries(values) });
}
</script>
