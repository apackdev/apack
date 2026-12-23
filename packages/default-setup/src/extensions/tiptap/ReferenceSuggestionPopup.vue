<template>
  <SuggestionList
    v-if="suggestion.active && suggestion.category === null"
    key="categories"
    :editor="editor"
    :at="suggestion.triggerPos"
    :items="meant"
    label="Reference categories"
    none="No matching categories"
    @choose="nameCategory"
    @close="drop"
  />
  <SuggestionList
    v-else-if="suggestion.active"
    key="items"
    :editor="editor"
    :at="suggestion.triggerPos"
    :items="found"
    :label="heading"
    :heading="heading"
    none="No matching items"
    @choose="insert"
    @back="leaveCategory"
    @close="drop"
  />
</template>

<script setup lang="ts">
import { computed } from 'vue';
import type { Editor } from '@tiptap/core';
import { getReferenceCategoryBinding, getReferenceTypeBinding } from '@apackdev/sdk/fe/references';
import { usePluginState } from '@apackdev/ui/components/tiptap/composables/usePluginState';
import SuggestionList from '@apackdev/ui/components/tiptap/SuggestionList';
import { isCategoryMeant, referenceSuggestionKey, writtenCategory } from './reference-suggestion.ts';
import { useReferenceItems, type ReferenceItem } from './useReferenceItems.ts';

/** What a `#` in a text can refer to: first a category, then something that is in it */
const props = defineProps<{ editor: Editor }>();

const suggestion = usePluginState(props.editor, referenceSuggestionKey);
const { categories, items } = useReferenceItems(
  computed(() => suggestion.value.category),
  computed(() => suggestion.value.query),
  computed(() => suggestion.value.active),
);

const heading = computed(() => categories.value.find(({ id }) => id === suggestion.value.category)?.declaration.label ?? '');

const meant = computed(() =>
  categories.value
    .filter(({ declaration }) => isCategoryMeant(declaration.label, suggestion.value.query))
    .map(({ id, featureRef, declaration: { label } }) => ({
      id: `${featureRef}/${id}`,
      category: id,
      label,
      icon: getReferenceCategoryBinding(id)?.binding.icon,
    })),
);

const found = computed(() =>
  items.value.map((item) => ({ ...item, detail: item.shortCode, icon: getReferenceTypeBinding(item.type)?.binding.icon })),
);

/** What was typed, from the `#` on */
const typed = () => ({ from: suggestion.value.triggerPos, to: props.editor.state.selection.head });

function nameCategory({ category, label }: { category: string; label: string }) {
  const { from, to } = typed();
  const { view, state } = props.editor;
  view.dispatch(state.tr.insertText(writtenCategory(label), from + 1, to).setMeta(referenceSuggestionKey, category));
}

function leaveCategory() {
  const { from, to } = typed();
  props.editor.view.dispatch(props.editor.state.tr.delete(from + 1, to));
}

function drop() {
  const { from, to } = typed();
  props.editor.view.dispatch(props.editor.state.tr.delete(from, to));
}

function insert({ id, type, shortCode, label }: ReferenceItem) {
  const { from, to } = typed();
  const { view, state } = props.editor;
  const reference = state.schema.nodes.reference!.create({ refType: type, refId: id, shortCode, label });
  view.dispatch(state.tr.replaceWith(from, to, [reference, state.schema.text(' ')]));
}
</script>
