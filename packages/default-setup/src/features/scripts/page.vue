<template>
  <div class="h-full bg-base text-base text-fg">
    <!-- It stays while a script is open, so its search and what is selected are there when the person comes back -->
    <ScriptList v-show="!open" :scripts="all.data" @open="go" @added="goToNew" />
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
import { useFeature } from './window.ts';

const place = usePlace<{ Script: { id: string } }>();
const { view } = useFeature('scripts');
const all = view.all();

const open = computed(() => place.at('Script'));
/** The one that was made a moment ago, whose name is to be written first */
const added = ref<string>();

const go = (id: string) => place.go('Script', { id });
function goToNew(id: string) {
  added.value = id;
  go(id);
}
</script>
