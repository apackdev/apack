<template>
  <Example of="TextField" stacked>
    <TextField v-model="name" label="Name" hint="As it is shown in the list." placeholder="Groceries" />
    <TextField v-model="name" label="Name" error="There is a list of this name" />
    <div class="flex gap-2">
      <TextField v-model="name" size="sm" label="Small" />
      <TextField v-model="name" label="With an icon" :icon="AtSign" />
      <TextField v-model="name" label="Disabled" disabled />
    </div>
    <TextField v-model="name" label="With a button in it">
      <template #after><IconButton size="sm" class="mr-0.5" :icon="FolderOpen" label="Choose a folder…" /></template>
    </TextField>
    <TextField v-model="name" bare label="A title, changed where it stands" class="text-lg font-medium" />
  </Example>
  <Example of="TextArea" stacked>
    <TextArea v-model="text" label="Instructions" hint="It grows with what is written in it." />
    <TextArea v-model="code" label="Command" mono :rows="2" />
    <TextArea v-model="code" label="Command" mono :rows="2" error="No such script" />
  </Example>
  <Example of="NumberField" stacked>
    <div class="flex items-start gap-2">
      <NumberField v-model="count" label="Keep at most" unit="lines" :min="100" :max="10000" :step="100" />
      <NumberField v-model="count" label="Keep at most" error="At most 10,000" />
      <NumberField v-model="count" label="Keep at most" disabled />
    </div>
  </Example>
  <Example of="SearchBox" stacked>
    <SearchBox v-model="searched" label="Search notes" />
    <SearchBox v-model="searched" size="sm" label="Search notes" loading />
  </Example>
  <Example of="FindBar"><FindBar v-model="found" class="w-full" label="Find in page" :of="12" :at="3" /></Example>
  <Example of="FindBar, where the newest is first" stacked>
    <FindBar
      v-for="none in [false, true]"
      :key="String(none)"
      v-model="found"
      v-model:match-case="matchesCase"
      label="Find in terminal"
      newest-first
      :of="none ? 0 : 200"
      :at="3"
      more
      none="None in recent output"
    />
  </Example>
  <Example of="RenameField" stacked>
    <RenameField
      v-if="isRenaming"
      name="notes.md"
      label="New name of notes.md"
      is-file-name
      :validate="(name) => (name.includes('/') ? 'A name can\'t contain /' : undefined)"
      @end="isRenaming = false"
    />
    <p v-else>notes.md <Button variant="link" tone="accent" @click="isRenaming = true">Rename</Button></p>
  </Example>
  <Example of="TagField" stacked>
    <TagField v-model="tags" label="Labels" :options="LABELS" allow-new />
    <TagField v-model="tags" label="Labels" :options="LABELS" disabled />
  </Example>
  <Example of="ShortcutField">
    <ShortcutField v-model="shortcut" label="Open the terminal" hint="Press it, and then the keys." />
  </Example>
  <Example of="DirectoryField" stacked>
    <DirectoryField v-model="directory" label="Folder" none-label="Last opened folder" />
  </Example>
</template>

<script setup lang="ts">
import { ref } from 'vue';
import { AtSign, FolderOpen } from 'lucide-vue-next';
import type { Shortcut } from '@apackdev/sdk/utils/pure';
import Button from '@apackdev/ui/design/Button';
import DirectoryField from '@apackdev/ui/design/DirectoryField';
import FindBar from '@apackdev/ui/design/FindBar';
import IconButton from '@apackdev/ui/design/IconButton';
import NumberField from '@apackdev/ui/design/NumberField';
import RenameField from '@apackdev/ui/design/RenameField';
import SearchBox from '@apackdev/ui/design/SearchBox';
import ShortcutField from '@apackdev/ui/design/ShortcutField';
import TagField from '@apackdev/ui/design/TagField';
import TextArea from '@apackdev/ui/design/TextArea';
import TextField from '@apackdev/ui/design/TextField';
import Example from './Example.vue';

const LABELS = [{ name: 'bug', color: '#f87171' }, { name: 'idea', color: '#60a5fa' }, { name: 'later' }];

const name = ref('Groceries');
const text = ref('Answer in one paragraph.\nSay what you are not sure of.');
const code = ref('npm run spec -- gallery');
const count = ref<number | undefined>(1000);
const searched = ref('');
const found = ref('carrots');
const matchesCase = ref(true);
const isRenaming = ref(false);
const tags = ref<readonly string[]>(['bug', 'later']);
const shortcut = ref<Shortcut | null>('cmd+j');
const directory = ref<string | null>(null);
</script>
