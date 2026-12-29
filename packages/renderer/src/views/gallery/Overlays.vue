<template>
  <Example of="Menu">
    <Menu :items="ITEMS"><Button :icon="ChevronDown">Actions</Button></Menu>
    <Menu :items="ITEMS" align="end"><IconButton :icon="Ellipsis" label="More" /></Menu>
    <Menu :items="ITEMS" disabled><Button>Disabled</Button></Menu>
  </Example>
  <Example of="ContextMenu">
    <ContextMenu :items="ITEMS">
      <p class="w-full rounded-md border border-dashed border-line-strong p-3 text-center text-fg-muted">Right click here</p>
    </ContextMenu>
  </Example>
  <Example of="Picker">
    <Picker label="Add a step" :options="STEPS" :other="commandOf" @pick="notify({ kind: 'info', title: `It would add ${$event}` })">
      <Button :icon="Plus">Add a step</Button>
    </Picker>
  </Example>
  <Example of="Popover">
    <Popover label="Filters" content-class="w-64 p-3">
      <template #trigger><Button :icon="ListFilter">Filters</Button></template>
      <template #default="{ close }">
        <div class="flex flex-col gap-3">
          <Checkbox v-model="isOn" label="Only mine" />
          <Button size="sm" class="self-end" @click="close()">Done</Button>
        </div>
      </template>
    </Popover>
    <Popover label="Tip" stays-open content-class="w-64 p-3">
      <template #trigger><Button :icon="Lightbulb">Tip, which stays open</Button></template>
      <p class="text-sm text-fg-muted">The page can be used meanwhile, and Escape closes this.</p>
    </Popover>
  </Example>
  <Example of="Tooltip">
    <Tooltip v-for="side in SIDES" :key="side" text="Says what it is about" :side="side" :shortcut="side === 'top' ? 'cmd+k' : undefined">
      <Button variant="outline">{{ inWords(side) }}</Button>
    </Tooltip>
  </Example>
  <Example of="Dialog">
    <Button v-for="size in SIZES" :key="size" @click="opened = size">{{ inWords(size) }}</Button>
    <Button tone="danger" @click="opened = 'danger'">Dangerous</Button>
    <Dialog
      :open="opened === 'danger'"
      title="Delete “Groceries”?"
      description="Its 3 subnotes go with it."
      size="sm"
      action="Delete"
      danger
      @submit="opened = undefined"
      @update:open="opened = undefined"
    />
    <Dialog
      v-for="size in SIZES"
      :key="size"
      :open="opened === size"
      :size="size"
      title="New list"
      description="It is shown beside the others."
      action="Create"
      :action-disabled="!name.trim()"
      @submit="opened = undefined"
      @update:open="opened = undefined"
    >
      <TextField v-model="name" label="Name" />
    </Dialog>
  </Example>
  <Example of="notify, confirm and ask">
    <Button v-for="kind in KINDS" :key="kind" @click="tell(kind)">{{ inWords(kind) }}</Button>
    <Button @click="question">Confirm</Button>
    <Button @click="nameFolder">Ask</Button>
  </Example>
  <Example of="ImageLightbox">
    <Button :icon="Image" @click="isPictureOpen = true">Show a picture</Button>
    <ImageLightbox v-model="isPictureOpen" :image-src="PICTURE" />
  </Example>
</template>

<script setup lang="ts">
import { ref } from 'vue';
import { ChevronDown, Ellipsis, Image, Lightbulb, ListFilter, Pencil, Plus, Trash2 } from 'lucide-vue-next';
import { ask, confirm, notify, type Notice } from '@apackdev/sdk/fe';
import { inWords } from '@apackdev/sdk/utils/pure';
import Button from '@apackdev/ui/design/Button';
import Checkbox from '@apackdev/ui/design/Checkbox';
import ContextMenu from '@apackdev/ui/design/ContextMenu';
import Dialog from '@apackdev/ui/design/Dialog';
import IconButton from '@apackdev/ui/design/IconButton';
import ImageLightbox from '@apackdev/ui/design/ImageLightbox';
import Menu, { type MenuItem } from '@apackdev/ui/design/Menu';
import Picker, { type SelectOption } from '@apackdev/ui/design/Picker';
import Popover from '@apackdev/ui/design/Popover';
import TextField from '@apackdev/ui/design/TextField';
import Tooltip from '@apackdev/ui/design/Tooltip';
import Example from './Example.vue';

const ITEMS: MenuItem[] = [
  { heading: 'Groceries' },
  { label: 'Rename', icon: Pencil, shortcut: 'f2' },
  { label: 'Pinned', checked: true },
  { label: 'Move to', items: [{ label: 'Home' }, { label: 'Work' }] },
  { label: 'Export', disabled: true },
  { separator: true },
  { label: 'Delete…', icon: Trash2, danger: true, shortcut: 'cmd+backspace' },
];
const STEPS = [
  { heading: 'Often used' },
  { value: 'a prompt', label: 'Ask a model', description: 'Sends a prompt and keeps what is answered' },
  { value: 'an action', label: 'Run an action' },
  { heading: 'What decides' },
  { value: 'a condition', label: 'Only if…' },
];
/** What is searched for is a command to run, too */
const commandOf = (words: string): SelectOption<string> | undefined => (words ? { value: words, label: `Run “${words}”` } : undefined);
const SIDES = ['top', 'right', 'bottom', 'left'] as const;
const SIZES = ['sm', 'md', 'lg', 'full'] as const;
const KINDS = ['info', 'success', 'warning', 'error'] as const;
/** A picture that needs no file and no network */
const PICTURE = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360"><rect width="640" height="360" fill="#1e6fd9"/><circle cx="320" cy="180" r="90" fill="#fff"/></svg>')}`;

const isOn = ref(true);
const name = ref('');
const opened = ref<(typeof SIZES)[number] | 'danger'>();
const isPictureOpen = ref(false);

const tell = (kind: Notice['kind']) =>
  notify({ kind, title: 'Notes exported', text: '42 notes in ~/Desktop/notes', action: { label: 'Show folder', run: () => {} } });

async function question() {
  const isSure = await confirm({ title: 'Restart the app?', text: 'What runs in it stops.', action: 'Restart' });
  notify({ kind: 'info', title: isSure ? 'It would restart now' : 'It goes on' });
}
async function nameFolder() {
  const folder = await ask({ title: 'Name the folder', value: 'Work', action: 'Create' });
  if (folder !== undefined) notify({ kind: 'info', title: `It would be called ${folder}` });
}
</script>
