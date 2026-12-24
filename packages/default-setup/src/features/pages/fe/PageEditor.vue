<template>
  <article class="flex h-full min-w-0 flex-col" :aria-label="titleOf({ title: title.text })">
    <header
      class="flex min-h-9 shrink-0 flex-wrap items-center justify-end gap-x-0.5 gap-y-1 px-2 py-1"
      :class="isTrashed && 'bg-danger/10'"
    >
      <p v-if="isTrashed" class="flex min-w-0 flex-1 items-center gap-2 pl-2 text-sm text-fg" :title="formatDateTime(page.trashedAt)">
        <Trash2 :size="14" class="shrink-0 text-danger" aria-hidden="true" />
        Moved to the trash {{ formatRelativeTime(page.trashedAt, now) }}
      </p>
      <SavedMark :texts="[title, body, description]" class="mr-1.5" />
      <template v-if="isTrashed">
        <Button size="sm" @click="restore([page.id])">Restore</Button>
        <Button size="sm" tone="danger" @click="destroy">Delete for good</Button>
      </template>
      <template v-else-if="entry">
        <IconButton
          :icon="Star"
          :label="page.favorite ? 'Remove from favorites' : 'Add to favorites'"
          :pressed="page.favorite"
          @click="change(page.id, { favorite: !page.favorite })"
        />
        <Menu :items="() => pageMenu(pages, entry!, { isOpen: true, isChanged: page.isChanged })" align="end">
          <IconButton :icon="Ellipsis" label="What to do with the page" />
        </Menu>
      </template>
    </header>
    <ConflictNotice :text="title" message="The title was changed in another window." />
    <ConflictNotice :text="description" message="What the command does was changed in another window." />
    <ConflictNotice :text="body" message="The same lines were changed in another window." />

    <div class="relative min-h-0 flex-1">
      <FindInText v-if="editor?.editor" :editor="editor.editor" />
      <div ref="scroller" class="h-full overflow-y-auto">
        <div class="mx-auto flex min-h-full w-full max-w-3xl flex-col px-6 pb-16">
          <div class="flex items-start gap-2">
            <EmojiPicker
              :model-value="page.icon"
              :label="`Icon of ${titleOf(page)}`"
              size="lg"
              :disabled="isTrashed"
              @update:model-value="change(page.id, { icon: $event })"
            >
              <PageIcon :page="page" :size="26" />
            </EmojiPicker>
            <TextArea
              ref="titleField"
              label="Title"
              hide-label
              bare
              :rows="1"
              class="page-title min-w-0 flex-1 pt-1 font-bold"
              placeholder="Untitled"
              :model-value="title.text"
              :disabled="isTrashed"
              @update:model-value="title.text = asTitle($event)"
              @keydown="onTitleKey"
            />
          </div>

          <div class="page-facts flex flex-col gap-1.5 pb-3">
            <div class="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-fg-subtle">
              <Checkbox
                v-if="isTask(page)"
                label="Done"
                :model-value="page.completed === true"
                :disabled="isTrashed"
                @update:model-value="change(page.id, { completed: $event })"
              />
              <PageTags
                v-if="page.tags.length > 0 || !isTrashed"
                :tags="page.tags"
                :disabled="isTrashed"
                @change="change(page.id, { tags: $event })"
              />
              <span v-if="page.shortCode" class="flex items-center">
                {{ page.shortCode }}<CopyButton :text="page.shortCode" label="Copy its code" />
              </span>
              <span :title="`Made: ${formatDateTime(page.createdAt)}`">Changed {{ formatRelativeTime(page.updatedAt, now) }}</span>
            </div>
            <TextField
              v-if="page.type === 'command'"
              v-model="description.text"
              label="What it does"
              :hint="commandHint"
              placeholder="In a line, shown beside its name while one is chosen"
              :disabled="isTrashed"
            />
          </div>

          <TiptapEditor
            ref="editor"
            mode="editor"
            show-gutter
            :class="below.length > 0 || linking.data?.length ? 'min-h-32' : 'grow'"
            label="Text of the page"
            placeholder="Write something, or choose what to add with +"
            :model-value="body.text"
            :entity-id="page.id"
            :disabled="isTrashed"
            @update:model-value="body.text = $event"
            @focus-title="focusTitle"
            @image-click="showImage"
          />

          <div class="page-facts flex flex-col gap-4">
            <section v-if="below.length > 0">
              <h2 class="flex items-center gap-1 pb-1 text-xs font-medium text-fg-subtle">
                Pages in this one
                <IconButton :icon="Plus" label="New page in this one" size="sm" @click="pages.add({}, inThis)" />
              </h2>
              <PageLinks :shown="below" />
            </section>
            <section v-if="linking.data?.length">
              <h2 class="pb-1 text-xs font-medium text-fg-subtle">Linked from</h2>
              <PageLinks :shown="linking.data" />
            </section>
          </div>
        </div>
      </div>
    </div>
    <ImageLightbox v-model="isImageOpen" :image-src="image" />
  </article>
</template>

<script setup lang="ts">
import { computed, provide, ref, useTemplateRef, watch } from 'vue';
import { Ellipsis, FileText, Plus, Star, Trash2 } from 'lucide-vue-next';
import { EXTRA_BLOCK_ITEMS_KEY } from '@apackdev/sdk/fe';
import TiptapEditor from '@apackdev/ui/components/tiptap/TiptapEditor';
import { useNow } from '@apackdev/ui/composables/useNow';
import Button from '@apackdev/ui/design/Button';
import Checkbox from '@apackdev/ui/design/Checkbox';
import CopyButton from '@apackdev/ui/design/CopyButton';
import EmojiPicker from '@apackdev/ui/design/EmojiPicker';
import IconButton from '@apackdev/ui/design/IconButton';
import ImageLightbox from '@apackdev/ui/design/ImageLightbox';
import Menu from '@apackdev/ui/design/Menu';
import TextArea from '@apackdev/ui/design/TextArea';
import TextField from '@apackdev/ui/design/TextField';
import { formatDateTime, formatRelativeTime } from '@apackdev/ui/format';
import type { PageText } from '../commands.ts';
import { commandName, isTask, shownUnder, titleOf, type PagePlace } from '../tree.ts';
import type { OpenPage } from '../views.ts';
import ConflictNotice from './ConflictNotice.vue';
import FindInText from './FindInText.vue';
import { pageMenu } from './menus.ts';
import PageIcon from './PageIcon.vue';
import PageLinks from './PageLinks.vue';
import PageTags from './PageTags.vue';
import { usePages } from './pages.ts';
import SavedMark from './SavedMark.vue';
import { useSavedText } from './saved-text.ts';
import { useKeptScroll } from './scroll.ts';

// Another page gets another one of these: what is typed, the cursor and what can be undone are of one page
const props = defineProps<{
  page: OpenPage;
  /** Whether it is beside the list of tasks it is, or is in: the keys stay there then, and the tasks are listed there alone */
  isBesideTasks: boolean;
}>();
const { id } = props.page;

const pages = usePages();
const { tree, change, restore, run } = pages;
const entry = computed(() => tree.value.page(id));
const isTrashed = computed(() => props.page.trashedAt !== undefined);
const now = useNow();

const textOf = (field: PageText) =>
  useSavedText(() => ({
    name: `${id}/${field}`,
    text: props.page[field] ?? '',
    save: (text, base) => run.save({ id, field, text, base }),
  }));
const title = textOf('title');
const body = textOf('content');
const description = textOf('description');

const inThis: PagePlace = { target: id, position: 'inside' };
const below = computed(() => {
  const isListed = props.isBesideTasks && props.page.type === 'tasklist';
  return entry.value && !isListed ? shownUnder(tree.value, entry.value) : [];
});
const linking = pages.view.backlinks({ id });
provide(EXTRA_BLOCK_ITEMS_KEY, [{ label: 'Page in this one', icon: FileText, command: () => void pages.add({}, inThis) }]);

const commandHint = computed(() => {
  const name = `/${commandName(title.text) || 'its-title'}`;
  if (!body.text.trim()) return `Typed as ${name} in a chat. Without a text, a flow carries it out.`;
  return `Typed as ${name} in a chat, which sends the text. $ARGUMENTS in it stands for what is typed after the name.`;
});

const titleField = useTemplateRef<InstanceType<typeof TextArea>>('titleField');
const editor = useTemplateRef<InstanceType<typeof TiptapEditor>>('editor');
useKeptScroll(() => id, useTemplateRef<HTMLElement>('scroller'));

const focusText = () => editor.value?.editor?.commands.focus('start', { scrollIntoView: false });
function focusTitle() {
  titleField.value?.focus();
  titleField.value?.select(title.text.length);
}
watch(
  () => editor.value?.editor,
  (made) => {
    if (!made) return;
    pages.giveKeys(id, {
      name() {
        titleField.value?.focus();
        titleField.value?.select();
      },
      text() {
        if (!props.isBesideTasks) focusText();
      },
    });
  },
  { flush: 'post' },
);

/** A title is one line, however many it takes to be seen whole */
const asTitle = (typed: string) => typed.replace(/\s*\n\s*/g, ' ');
const isOnOneLine = (field: HTMLElement) => field.clientHeight < 2 * parseFloat(getComputedStyle(field).lineHeight);

/** The keys that lead out of the title lead to the text */
function onTitleKey(event: KeyboardEvent) {
  if (event.isComposing) return;
  const field = event.target as HTMLTextAreaElement;
  const isAtEnd = field.selectionStart === field.value.length;
  const isAlone = !(event.metaKey || event.ctrlKey || event.altKey || event.shiftKey);
  const leads =
    event.key === 'Tab' || (event.key === 'ArrowRight' && isAtEnd) || (event.key === 'ArrowDown' && (isAtEnd || isOnOneLine(field)));
  if (event.key === 'Enter' || (isAlone && leads)) {
    event.preventDefault();
    focusText();
  }
}

const destroy = () => void pages.destroy(props.page);

const isImageOpen = ref(false);
const image = ref('');
function showImage(source: string) {
  image.value = source;
  isImageOpen.value = true;
}
</script>

<style scoped>
/* The title of what is written, which is larger than anything around it */
.page-title {
  font-size: 1.75rem;
  line-height: 1.25;
}
/* In line with the text, which leaves room on its left for what moves a block */
.page-facts {
  padding-left: 3.25rem;
}
</style>
