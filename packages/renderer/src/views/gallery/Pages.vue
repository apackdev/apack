<template>
  <Example of="Section" stacked>
    <Section title="Terminals" help="How a terminal looks and what it does.">
      <template #actions><IconButton size="sm" :icon="RotateCcw" label="Back to the defaults" /></template>
      <p class="text-fg-muted">Its content, with room around it</p>
    </Section>
    <Section title="Danger" danger><p class="text-fg-muted">What can't be undone</p></Section>
    <Section title="Without a frame" frame="none"><p class="text-fg-muted">One thing under another</p></Section>
  </Example>
  <Example of="ActionRow" stacked>
    <Section title="On this device" frame="lined">
      <ActionRow class="p-4" label="Clear the cache" help="Frees 24 MB."><Button>Clear</Button></ActionRow>
      <ActionRow class="p-4" label="Reset the app" help="Everything in it is deleted."><Button tone="danger">Reset…</Button></ActionRow>
    </Section>
  </Example>
  <Example of="EmptyState">
    <EmptyState class="w-full" :icon="Blocks" title="No packs are installed" text="A pack brings the app its features.">
      <Button variant="solid" tone="accent">Install…</Button>
    </EmptyState>
  </Example>
  <Example of="LoadState" stacked>
    <LoadState what="the packs" />
    <LoadState :of="{ error: 'The list of them is broken.', refresh }" what="the packs" />
    <LoadState inset :of="{ data: [], error: 'The list of them is broken.', refresh }" what="the packs" />
  </Example>
  <Example of="Banner" stacked>
    <Banner tone="info">
      The built-in version has changed since you edited this flow.
      <template #actions><Button size="sm">Compare</Button></template>
    </Banner>
    <Banner tone="warning" inset>This flow was changed somewhere else while you were editing it.</Banner>
    <Banner tone="danger" inset>Couldn't save the flow: The disk is full</Banner>
  </Example>
  <Example of="PanelResizer" stacked>
    <div v-for="subtle in [false, true]" :key="`${subtle}`" class="flex h-24 w-full border border-line text-fg-muted">
      <p class="shrink-0 truncate p-2" :style="{ width: `${width}px` }">A list</p>
      <PanelResizer orientation="horizontal" label="Resize the list" :subtle="subtle" @resize="width += $event" />
      <p class="min-w-0 flex-1 truncate p-2" :class="subtle && 'border-l border-line'">What is chosen in it</p>
    </div>
  </Example>
  <Example of="TransferPanel" stacked>
    <TransferPanel
      kind="import"
      label="Import notes"
      help="A folder of Markdown files."
      :look="find"
      action="Import 3 notes"
      :run="bringIn"
    />
    <TransferPanel kind="export" label="Export notes" :formats="FORMATS" :run="writeOut" />
  </Example>
  <Example of="TransferEnd" stacked>
    <TransferEnd failed="Import failed" :result="ENDED" :at="Date.UTC(2026, 0, 5, 9, 30)" />
    <TransferEnd failed="Import failed" :result="{ failed: 'The folder holds no notes' }" />
  </Example>
  <Example of="SchemaForm, for a page" wide stacked>
    <SchemaForm v-model="settings" variant="cards" :schema="SCHEMA" :layout="LAYOUT" :defaults="DEFAULTS" />
  </Example>
  <Example of="SchemaForm, for a panel"><SchemaForm v-model="settings" class="w-full" :schema="SCHEMA" /></Example>
</template>

<script setup lang="ts">
import { ref } from 'vue';
import { Blocks, RotateCcw } from 'lucide-vue-next';
import SchemaForm, { type FormLayout, type JsonSchema } from '@apackdev/ui/components/SchemaForm';
import TransferEnd, { type TransferResult } from '@apackdev/ui/components/TransferEnd';
import TransferPanel from '@apackdev/ui/components/TransferPanel';
import ActionRow from '@apackdev/ui/design/ActionRow';
import Banner from '@apackdev/ui/design/Banner';
import Button from '@apackdev/ui/design/Button';
import EmptyState from '@apackdev/ui/design/EmptyState';
import IconButton from '@apackdev/ui/design/IconButton';
import LoadState from '@apackdev/ui/design/LoadState';
import PanelResizer from '@apackdev/ui/design/PanelResizer';
import Section from '@apackdev/ui/design/Section';
import Example from './Example.vue';

const refresh = () => {};
const width = ref(200);

const FORMATS = [
  { value: 'markdown', label: 'Markdown' },
  { value: 'json', label: 'JSON' },
];
const ENDED: TransferResult = {
  done: '41 of 42 notes exported',
  details: ['Pictures: 12 copied'],
  path: '/Users/sam/Desktop/notes',
  problems: ["“Garden” holds a picture that isn't there any more"],
};
const find = async () => 3;
const bringIn = async (): Promise<TransferResult> => ({ done: '3 notes imported', details: ['1 was there already'] });
const writeOut = async (): Promise<TransferResult> => ({ failed: "The folder can't be written to" });

/** A field for each way there is to draw one */
const SCHEMA: JsonSchema = {
  type: 'object',
  properties: {
    isOn: { type: 'boolean', title: 'Restore the terminals', description: 'Those that were open when the app was closed.' },
    name: { type: 'string', title: 'Name', 'x-placeholder': 'Terminal' },
    folder: { type: ['string', 'null'], title: 'Folder', 'x-control': 'directory', 'x-placeholder': 'The one opened last' },
    keys: { type: ['string', 'null'], title: 'Shortcut', 'x-control': 'shortcut' },
    cursor: { enum: ['block', 'bar'], title: 'Cursor', 'x-labels': { block: 'Block', bar: 'Bar' }, 'x-control': 'segmented' },
    color: { type: ['string', 'null'], title: 'Color', 'x-control': 'color' },
    order: { enum: ['newest', 'name'], title: 'Order', 'x-labels': { newest: 'Newest', name: 'Name' } },
    lines: { type: 'integer', title: 'Keep at most', minimum: 100, maximum: 10000, 'x-unit': 'lines' },
    share: { type: 'integer', title: 'Opacity', minimum: 0, maximum: 100, 'x-control': 'slider', 'x-unit': '%' },
    ignored: { type: 'array', items: { type: 'string' }, title: 'Ignored folders', description: 'Enter takes what is written.' },
    scripts: {
      type: 'array',
      title: 'Scripts',
      items: {
        type: 'object',
        properties: {
          name: { type: 'string', title: 'Name' },
          command: { type: 'string', title: 'Command' },
          auto: { type: 'boolean', title: 'At start' },
        },
        required: ['name', 'command'],
      },
    },
    variables: { type: 'object', additionalProperties: { type: 'string' }, title: 'Variables' },
    prompt: { type: 'string', title: 'Instructions', 'x-control': 'textarea' },
  },
};
const LAYOUT: FormLayout = [
  { title: 'Terminals', fields: ['isOn', 'name', 'folder', 'keys', 'cursor', 'color'] },
  { title: 'Lists', fields: ['order', 'lines', 'share', 'ignored', 'scripts', 'variables'] },
];
const DEFAULTS = {
  isOn: true,
  name: '',
  folder: null,
  keys: 'cmd+j',
  cursor: 'block',
  color: null,
  order: 'newest',
  lines: 1000,
  share: 100,
  ignored: ['node_modules', 'dist'],
  scripts: [{ name: 'Test', command: 'npm test', auto: false }],
  variables: { NODE_ENV: 'development' },
  prompt: '',
};
const settings = ref<unknown>(DEFAULTS);
</script>
