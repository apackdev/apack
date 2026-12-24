<template>
  <div class="flex h-full min-h-0 flex-col">
    <header class="flex h-header shrink-0 items-center gap-2 border-b border-line px-3">
      <IconButton :icon="ArrowLeft" :label="backLabel" size="sm" @click="emit('back')" />
      <TextField
        ref="field"
        v-model="topic"
        label="Name"
        hide-label
        bare
        placeholder="Thread name"
        class="min-w-0 flex-1 text-base font-medium"
        @blur="emit('named')"
      />
      <Select v-model="status" label="Status" hide-label size="sm" class="w-36 shrink-0" :options="statuses" />
      <slot name="actions" />
    </header>
    <p v-if="failure" role="alert" class="shrink-0 border-b border-line bg-danger/10 px-3 py-1.5 text-sm text-danger">
      Couldn’t save the thread: {{ failure }}
    </p>
    <slot name="notices" />
    <div class="min-h-0 flex-1 overflow-y-auto">
      <div class="mx-auto flex max-w-4xl flex-col gap-6 p-4">
        <Section title="Instructions">
          <TiptapEditor
            v-model="instructions"
            mode="editor"
            label="Instructions"
            show-gutter
            :entity-id="imagesOf"
            placeholder="Enter instructions for the agent"
          />
        </Section>
        <TagField v-model="tags" label="Tags" placeholder="Add tags…" :options="settings?.tags ?? []" />
        <slot />
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, useTemplateRef } from 'vue';
import { ArrowLeft } from 'lucide-vue-next';
import TiptapEditor from '@apackdev/ui/components/tiptap/TiptapEditor';
import IconButton from '@apackdev/ui/design/IconButton';
import Section from '@apackdev/ui/design/Section';
import Select from '@apackdev/ui/design/Select';
import TagField from '@apackdev/ui/design/TagField';
import TextField from '@apackdev/ui/design/TextField';
import { useSettings } from '#generated/fe.ts';
import { dotOf } from '../../components/dot-of.ts';

/** What a thread says of itself, to edit */
const props = defineProps<{
  /** Where its arrow leads: `All threads` */
  backLabel: string;
  /** Whose the pictures in the instructions are, by its id */
  imagesOf: string;
  /** Why the last save didn't happen */
  failure?: string;
  /** Its name is what is written first */
  isNew?: boolean;
}>();
const topic = defineModel<string>('topic', { required: true });
const status = defineModel<string>('status', { required: true });
const instructions = defineModel<string>('instructions', { required: true });
const tags = defineModel<string[]>('tags', { required: true });
const emit = defineEmits<{ 'back': []; /** The name was left */ 'named': [] }>();
defineSlots<{ default(): unknown; /** At the end of the header */ actions(): unknown; /** Under the header */ notices?(): unknown }>();

const { value: settings } = useSettings('threads');

/** With its own, where that is one there is no more */
const statuses = computed(() => {
  const known = settings.value?.statuses ?? [];
  const all = known.some(({ label }) => label === status.value) ? known : [...known, { label: status.value, color: undefined }];
  return all.map(({ label, color }) => ({ value: label, label, icon: dotOf(color) }));
});

const field = useTemplateRef('field');
onMounted(() => {
  if (props.isNew) field.value?.focus();
});
defineExpose({ focus: () => field.value?.focus() });
</script>
