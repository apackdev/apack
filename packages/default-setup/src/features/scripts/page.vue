<template>
  <div class="h-full bg-base text-base text-fg">
    <!-- It stays while a script is open, so its search and what is selected are there when the person comes back -->
    <ScriptList v-show="!open" :scripts="all.data" @open="go" @added="go($event, true)" />
    <ScriptEditor
      v-if="open"
      :id="open.id"
      :key="open.id"
      :is-new="open.id === added"
      :scripts="all.data ?? []"
      @open="go"
      @close="place.home()"
    />
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { usePlace } from '@apackdev/sdk/fe';
import ScriptEditor from './fe/ScriptEditor.vue';
import ScriptList from './fe/ScriptList.vue';
import { useFeature } from '#generated/fe.ts';

const place = usePlace<{ Script: { id: string } }>();
const { view } = useFeature('scripts');
const all = view.all();

const open = computed(() => place.at('Script'));
/** The one that was just made, whose name is what a person writes first */
const added = ref<string>();
function go(id: string, isNew = false) {
  added.value = isNew ? id : undefined;
  place.go('Script', { id });
}
</script>
