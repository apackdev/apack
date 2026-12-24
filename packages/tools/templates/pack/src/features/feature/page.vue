<script setup lang="ts">
import { useDraft } from '@apackdev/sdk/fe';
import Button from '@apackdev/ui/design/Button';
import EmptyState from '@apackdev/ui/design/EmptyState';
import LoadState from '@apackdev/ui/design/LoadState';
import TextField from '@apackdev/ui/design/TextField';
import { useFeature } from '#generated/fe.ts';

const { view, run } = useFeature('__FEATURE__');
const all = view.all();

// What is typed stays until it is added, whatever else the user opens meanwhile
const form = useDraft(() => ({ title: '' }));
const add = () => form.save((_changes, { title }) => run.add({ title }));
</script>

<template>
  <div class="flex flex-col gap-4 p-4">
    <form v-if="form.fields" class="flex items-start gap-2" @submit.prevent="add">
      <TextField v-model="form.fields.title" class="flex-1" label="Title" hide-label placeholder="Title" :error="form.failure?.message" />
      <Button type="submit">Add</Button>
    </form>
    <LoadState :of="all" what="the list" inset />
    <EmptyState v-if="all.data?.length === 0" title="Nothing here yet" text="Add the first one above." />
    <ul class="flex flex-col gap-2">
      <li v-for="item in all.data" :key="item.id" class="rounded-md border border-line p-3">
        <p class="text-sm font-medium">{{ item.title }}</p>
        <p v-if="item.body" class="text-sm text-fg-muted">{{ item.body }}</p>
      </li>
    </ul>
  </div>
</template>
