<script setup lang="ts">
import { PenLine, Plus, Trash2 } from 'lucide-vue-next';
import type { IdOf } from '@apackdev/sdk/define';
import { useDraft, usePageCommands, usePlace } from '@apackdev/sdk/fe';
// Bundled into this pack (`build.bundleUi`), its CSS with it; ProseMirror and tiptap's core still come from the app
import TiptapEditor from '@apackdev/ui/components/tiptap/TiptapEditor';
import Button from '@apackdev/ui/design/Button';
import EmptyState from '@apackdev/ui/design/EmptyState';
import IconButton from '@apackdev/ui/design/IconButton';
import LoadState from '@apackdev/ui/design/LoadState';
import RowButton from '@apackdev/ui/design/RowButton';
import TextField from '@apackdev/ui/design/TextField';
import { useFeature } from '#generated/fe.ts';

const place = usePlace<{ Scribble: { id: IdOf<'Scribble'> } }>();
const { view, run } = useFeature('scribbles');

const all = view.all();
const open = view.byId(() => place.at('Scribble'));
place.breadcrumbs(() => [{ label: open.data?.title }]);

async function add() {
  const added = await run.add();
  if (added.ok) place.go('Scribble', { id: added.value });
}
usePageCommands({ new: add });

const form = useDraft(() => open.data);
const save = () => form.save((changes) => run.save({ id: open.data!.id, changes }));

async function remove() {
  await run.remove({ id: open.data!.id });
  place.home();
}
</script>

<template>
  <div class="flex h-full text-base text-fg">
    <nav aria-label="Scribbles" class="flex w-56 flex-col gap-1 border-r border-line p-2">
      <Button :icon="Plus" @click="add">New scribble</Button>
      <LoadState :of="all" what="the scribbles" inset />
      <RowButton
        v-for="{ id, title } in all.data"
        :key="id"
        :icon="PenLine"
        :current="id === open.data?.id"
        @click="place.go('Scribble', { id })"
      >
        {{ title }}
      </RowButton>
    </nav>
    <section v-if="place.at('Scribble') && open.data !== null" class="flex min-w-0 flex-1 flex-col">
      <LoadState :of="open" what="the scribble" />
      <form v-if="form.fields" class="flex min-h-0 flex-1 flex-col gap-3 p-3" @submit.prevent="save">
        <TextField v-model="form.fields.title" label="Title" :error="form.failure?.message" />
        <TiptapEditor v-model="form.fields.body" label="Text" mode="editor" class="min-h-0 flex-1" />
        <div class="flex items-center gap-2">
          <Button type="submit" variant="solid" tone="accent" :disabled="!form.dirty" :loading="form.saving">Save</Button>
          <IconButton :icon="Trash2" label="Delete" tone="danger" @click="remove" />
        </div>
      </form>
    </section>
    <EmptyState v-else class="flex-1" :icon="PenLine" title="No scribble is open" text="Pick one, or write a new one." />
  </div>
</template>
