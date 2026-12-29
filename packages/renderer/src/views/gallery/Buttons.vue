<template>
  <Example of="Button" wide stacked>
    <div
      v-for="tone in TONES"
      :key="tone"
      class="flex items-center gap-2 rounded-lg"
      :class="tone === 'on-accent' ? 'bg-accent py-1 text-fg-on-accent' : 'text-fg-subtle'"
    >
      <span class="w-16 text-xs">{{ tone }}</span>
      <Button v-for="variant in VARIANTS" :key="variant" :variant="variant" :tone="tone">{{ inWords(variant) }}</Button>
      <Button variant="solid" :tone="tone" :icon="Plus">With an icon</Button>
      <Button :tone="tone" size="sm">Small</Button>
      <Button :tone="tone" loading>Loading</Button>
      <Button :tone="tone" disabled>Disabled</Button>
    </div>
    <p class="text-fg-muted">
      Among words: <Button variant="link" tone="accent">one that is seen</Button>, and
      <Button variant="link">one that is only found under the pointer</Button>.
    </p>
  </Example>
  <Example of="IconButton">
    <IconButton v-for="size in ['sm', 'md', 'lg'] as const" :key="size" :size="size" :icon="Pencil" label="Rename" shortcut="f2" />
    <IconButton :icon="Eye" label="Show hidden files" pressed />
    <IconButton :icon="House" label="Home" current />
    <IconButton :icon="Trash2" label="Delete" tone="danger" />
    <IconButton :icon="Plus" label="Add" variant="soft" />
    <IconButton :icon="Send" label="Send" variant="solid" tone="accent" />
    <IconButton :icon="RefreshCw" label="Reload" loading />
    <IconButton :icon="RefreshCw" label="Reload" disabled />
  </Example>
  <Example of="CopyButton">
    <code class="font-mono text-xs">npm run dev</code><CopyButton text="npm run dev" />
    <CopyButton text="npm run dev" label="Copy the command" size="md" />
  </Example>
  <Example of="RowButton" stacked>
    <div>
      <RowButton :icon="FileText" current>The one that is open</RowButton>
      <RowButton :icon="FileText">
        With a second line<span class="block text-xs text-fg-subtle">and what is at its end</span>
        <template #after><span class="text-xs text-fg-subtle">3h ago</span></template>
      </RowButton>
      <RowButton>Without an icon</RowButton>
      <RowButton :icon="FileText" disabled>Disabled</RowButton>
    </div>
  </Example>
  <Example of="Disclosure" stacked>
    <Disclosure v-model:open="isOpen" heading label="Changes">
      <template #about><span class="text-xs text-fg-subtle">3 files</span></template>
      <template #beside><IconButton size="sm" :icon="Plus" label="Stage all" /></template>
      <p class="px-2 py-1 text-fg-muted">What is under it</p>
    </Disclosure>
    <div>
      <Disclosure :icon="Terminal" label="npm test"><p class="px-2 py-1 text-fg-muted">42 passed</p></Disclosure>
      <Disclosure :icon="Terminal" label="npm run build" busy><p class="px-2 py-1 text-fg-muted">Building…</p></Disclosure>
    </div>
  </Example>
</template>

<script setup lang="ts">
import { ref } from 'vue';
import { Eye, FileText, House, Pencil, Plus, RefreshCw, Send, Terminal, Trash2 } from 'lucide-vue-next';
import { inWords } from '@apackdev/sdk/utils/pure';
import Button from '@apackdev/ui/design/Button';
import CopyButton from '@apackdev/ui/design/CopyButton';
import Disclosure from '@apackdev/ui/design/Disclosure';
import IconButton from '@apackdev/ui/design/IconButton';
import RowButton from '@apackdev/ui/design/RowButton';
import Example from './Example.vue';

const VARIANTS = ['solid', 'soft', 'ghost', 'outline'] as const;
const TONES = ['neutral', 'accent', 'on-accent', 'danger', 'success', 'warning'] as const;

const isOpen = ref(true);
</script>
