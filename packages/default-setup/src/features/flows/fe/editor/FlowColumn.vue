<template>
  <!-- A press beside the cards chooses none of them, as Escape on one does -->
  <div role="presentation" class="min-h-0 min-w-0 select-none overflow-auto bg-surface" @pointerdown.self="choose(undefined)">
    <div role="presentation" class="flex min-h-full w-max min-w-full flex-col items-center p-6" @pointerdown.self="choose(undefined)">
      <section
        v-for="trigger in document.triggers"
        :key="trigger.id"
        :aria-label="nameOf(trigger.id)"
        class="mb-6 flex flex-col items-center"
      >
        <FlowCard :trigger="trigger" />
        <StepList :list="{ trigger: trigger.id }" :steps="trigger.steps" is-last />
      </section>
      <Button size="sm" variant="ghost" :icon="Plus" @click="addStart">
        {{ document.triggers.length > 0 ? 'Start it another way too' : 'Say what starts it' }}
      </Button>
    </div>
  </div>
</template>

<script setup lang="ts">
import Button from '@apackdev/ui/design/Button';
import { Plus } from 'lucide-vue-next';
import { addTrigger } from '../../model/edits.ts';
import FlowCard from './FlowCard.vue';
import StepList from './StepList.vue';
import { useEditor } from './use-editor.ts';

/** The flow as cards: each trigger, and under it what it starts */
const { document, edit, choose, goTo, nameOf } = useEditor();

function addStart() {
  const made = addTrigger(document.value, { on: { event: '' }, steps: [] }, 'start');
  edit(made.document);
  void goTo(made.id);
}
</script>
