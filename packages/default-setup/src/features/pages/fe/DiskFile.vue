<template>
  <article class="flex h-full min-w-0 flex-col" :aria-label="name">
    <header class="flex h-9 shrink-0 items-center justify-end gap-0.5 px-2">
      <SavedMark :texts="[head, body]" class="mr-1.5" />
      <Menu v-if="entry" :items="() => fileMenu(pages, { id, entry: entry! })" align="end">
        <IconButton :icon="Ellipsis" label="What to do with the file" />
      </Menu>
    </header>
    <ConflictNotice :text="head" message="The front matter was changed on the disk." />
    <ConflictNotice :text="body" message="The file was changed on the disk." />

    <EmptyState v-if="isGone" title="This file can't be shown here" :text="problem" :icon="FileX">
      <Button v-if="entry" @click="openAsCode(entry.path)">Open as code</Button>
      <Button @click="load">Try again</Button>
      <Button @click="pages.open(id)">Open its folder</Button>
    </EmptyState>
    <div v-else-if="read" class="relative min-h-0 flex-1">
      <FindInText v-if="editor?.editor" :editor="editor.editor" />
      <div ref="scroller" class="h-full overflow-y-auto">
        <div class="mx-auto flex w-full max-w-3xl flex-col px-6" :class="isMarkdown ? 'min-h-full pb-16' : 'h-full pb-4'">
          <TextField
            ref="nameField"
            v-model="typedName"
            label="Name of the file"
            hide-label
            bare
            class="file-name ml-[3.25rem] font-bold"
            spellcheck="false"
            @change="rename"
            @keydown="onNameKey"
          />
          <p class="ml-[3.25rem] flex min-w-0 items-center gap-1.5 pb-3 text-xs text-fg-subtle">
            <HardDrive :size="12" class="shrink-0" aria-hidden="true" />
            <span class="truncate">{{ entry?.path ?? file }}</span>
          </p>
          <TextArea v-if="read.head || head.text" v-model="head.text" label="Front matter" mono class="mb-3 ml-[3.25rem]" />
          <TiptapEditor
            v-if="isMarkdown"
            ref="editor"
            mode="editor"
            show-gutter
            disable-images
            class="grow"
            label="Text of the file"
            :model-value="body.text"
            @update:model-value="body.text = $event"
            @focus-title="nameField?.focus()"
          />
          <PlainText v-else ref="plain" v-model="body.text" class="ml-[3.25rem] min-h-0 flex-1" label="Text of the file" />
        </div>
      </div>
    </div>
    <LoadState v-else class="flex-1" :of="{ refresh: load }" what="the file" />
  </article>
</template>

<script setup lang="ts">
import { computed, onScopeDispose, ref, shallowRef, useTemplateRef, watch } from 'vue';
import { Ellipsis, FileX, HardDrive } from 'lucide-vue-next';
import TiptapEditor from '@apackdev/ui/components/tiptap/TiptapEditor';
import Button from '@apackdev/ui/design/Button';
import EmptyState from '@apackdev/ui/design/EmptyState';
import IconButton from '@apackdev/ui/design/IconButton';
import LoadState from '@apackdev/ui/design/LoadState';
import Menu from '@apackdev/ui/design/Menu';
import TextArea from '@apackdev/ui/design/TextArea';
import TextField from '@apackdev/ui/design/TextField';
import type { FileText } from '../disk.ts';
import type { PageId } from '../entities.ts';
import ConflictNotice from './ConflictNotice.vue';
import { openAsCode } from './files.ts';
import FindInText from './FindInText.vue';
import { fileMenu } from './menus.ts';
import { nameOf, nodeIdOf, parentOf } from './nodes.ts';
import { usePages } from './pages.ts';
import PlainText from './PlainText.vue';
import SavedMark from './SavedMark.vue';
import { isCutOff, useSavedText } from './saved-text.ts';
import { useKeptScroll } from './scroll.ts';

// Another file gets another one of these. One that is given another name, or is moved, keeps this one, with the cursor
const props = defineProps<{ id: PageId; file: string }>();

const pages = usePages();
const { folders, run } = pages;
const name = computed(() => nameOf(props.file));
const isMarkdown = computed(() => /\.(?:md|markdown)$/i.test(name.value));

/** The file as the folder it is in lists it, which says where it is on the disk */
const entry = computed(() => {
  const listing = folders.listed({ id: props.id, file: parentOf(props.file) });
  return listing && 'entries' in listing ? listing.entries.find(({ file }) => file === props.file) : undefined;
});

const read = shallowRef<FileText>();
const problem = ref<string>();
let last: symbol | undefined;
async function load() {
  const turn = (last = Symbol(props.file));
  const answer = await run.readFile({ id: props.id, file: props.file });
  if (last !== turn || (!answer.ok && read.value && isCutOff(answer.failure))) return;
  if (answer.ok) read.value = answer.value;
  problem.value = answer.ok ? undefined : answer.failure.message;
}
/** Other windows save it too, and other programs write it, which is seen when this one comes back to the front */
const saves = pages.view.fileSaves(() => ({ id: props.id }));
watch([() => saves.data, () => props.id, () => props.file], load, { immediate: true });
window.addEventListener('focus', load);
onScopeDispose(() => window.removeEventListener('focus', load));

const partOf = (part: keyof FileText) =>
  useSavedText(() => {
    const { id, file } = props;
    return (
      read.value && {
        name: `${nodeIdOf({ id, file })}/${part}`,
        text: read.value[part],
        async save(text, base) {
          const saved = await run.saveFile({ id, file, part, text, base });
          const held = saved.ok ? saved.value : saved.failure.kind === 'changed' && saved.failure;
          if (held && read.value) read.value = { ...read.value, [part]: held.text };
          return saved;
        },
      }
    );
  });
const head = partOf('head');
const body = partOf('text');
/** A file that isn't there any more is still shown while it holds something that isn't stored */
const isGone = computed(() => problem.value !== undefined && head.isSaved && body.isSaved);

const typedName = ref(name.value);
watch(name, (now) => {
  typedName.value = now;
});
async function rename() {
  const typed = typedName.value.trim();
  if (typed) await pages.files.rename({ id: props.id, file: props.file }, typed);
  typedName.value = name.value;
}

const nameField = useTemplateRef<InstanceType<typeof TextField>>('nameField');
const plain = useTemplateRef<InstanceType<typeof PlainText>>('plain');
const editor = useTemplateRef<InstanceType<typeof TiptapEditor>>('editor');
useKeptScroll(() => nodeIdOf(props), useTemplateRef<HTMLElement>('scroller'));

function focusText() {
  if (plain.value) plain.value.focus();
  else editor.value?.editor?.commands.focus('start', { scrollIntoView: false });
}
/** A file that was just made gets its name first, and one that is gone to is typed in, once it can be */
watch(
  () => plain.value?.isReady() || editor.value?.editor !== undefined,
  (isReady) => {
    if (!isReady) return;
    pages.giveKeys(nodeIdOf(props), {
      name() {
        nameField.value?.focus();
        nameField.value?.select(0, name.value.replace(/\.[^.]+$/, '').length);
      },
      text: focusText,
    });
  },
  { flush: 'post' },
);

function onNameKey(event: KeyboardEvent) {
  if (event.isComposing) return;
  if (event.key === 'Enter' || event.key === 'ArrowDown') {
    event.preventDefault();
    focusText();
  } else if (event.key === 'Escape') {
    typedName.value = name.value;
  }
}
</script>

<style scoped>
.file-name {
  font-size: 1.5rem;
  line-height: 1.3;
}
</style>
