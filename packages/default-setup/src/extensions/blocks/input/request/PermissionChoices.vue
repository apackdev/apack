<template>
  <ChoicesOrWords
    :block-id="blockId"
    draft="instead"
    :opener="no && 'Say what to do instead…'"
    label="What should the agent do instead?"
    :action="`${no?.label} and send`"
    :sending="sending !== undefined"
    @say="(text) => $emit('answer', { kind: 'permission', choice: no!.id }, { text, agent: asker?.agent.id })"
  >
    <Button
      v-for="choice in request.choices"
      :key="choice.id"
      :variant="choice === request.choices[0] ? 'solid' : 'soft'"
      :tone="choice === request.choices[0] ? 'accent' : 'neutral'"
      :loading="sent?.choice === choice.id"
      :disabled="sending && sent?.choice !== choice.id"
      :aria-describedby="choice.settings || choice.grants ? `${id}-${choice.id}` : undefined"
      @click="$emit('answer', { kind: 'permission', choice: choice.id })"
      >{{ choice.label }}</Button
    >
    <template #notes>
      <template v-for="choice in request.choices" :key="choice.id">
        <SettingsNote
          v-if="choice.settings"
          :id="`${id}-${choice.id}`"
          :lead="`“${choice.label}” also changes`"
          :settings="choice.settings"
          :schema="asker?.agent.settings"
        />
        <p v-if="choice.grants" :id="`${id}-${choice.id}`" class="break-words text-xs text-fg-subtle">
          “{{ choice.label }}” covers <span class="font-mono">{{ Object.values(choice.grants).flat().join(', ') }}</span> for the rest of
          this thread.
        </p>
      </template>
    </template>
  </ChoicesOrWords>
</template>

<script setup lang="ts">
import { computed, useId } from 'vue';
import Button from '@apackdev/ui/design/Button';
import type { PermissionRequest } from '#features/agents/be/types.ts';
import { useAsker, type Instead, type Sending } from './answering.ts';
import ChoicesOrWords from './ChoicesOrWords.vue';
import SettingsNote from './SettingsNote.vue';

/** May it use this tool? A button for each choice the agent gives, and a "no" may say what to do instead */
const { request, blockId, sending } = defineProps<{ request: PermissionRequest; blockId: string; sending?: Sending }>();
defineEmits<{ answer: [answer: { kind: 'permission'; choice: string }, instead?: Instead] }>();

const id = useId();
const asker = useAsker(blockId);

const no = computed(() => request.choices.find(({ allows }) => !allows));
const sent = computed(() => (typeof sending === 'object' && sending.kind === 'permission' ? sending : undefined));
</script>
