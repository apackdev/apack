<template>
  <!-- The tree has these in the menu of the row, which is how the keyboard reaches them. A press leaves the keys where they
       are: a button here goes with the pointer or with its row, and would take them along -->
  <span v-if="actions.length > 0" class="flex shrink-0 items-center">
    <IconButton
      v-for="({ label, icon, danger, disabled, isBusy, run }, index) in actions"
      :key="index"
      :icon="icon"
      :label="label"
      :tone="danger ? 'danger' : 'neutral'"
      :disabled="disabled"
      :loading="isBusy"
      size="sm"
      tabindex="-1"
      class="!h-5 !w-5"
      :class="!always && !isBusy && 'hidden group-hover/row:inline-flex'"
      @mousedown.prevent
      @click="run()"
    />
  </span>
</template>

<script lang="ts">
/** Something that can be done to what a row is of: a button at its end, and an item of its menu */
export interface RowAction extends MenuAction {
  icon: Component;
  /** It is being done to this one */
  isBusy?: boolean;
  run(): void;
}
</script>

<script setup lang="ts">
import type { Component } from 'vue';
import IconButton from '@apackdev/ui/design/IconButton';
import type { MenuAction } from '@apackdev/ui/design/Menu';

defineProps<{
  actions: readonly RowAction[];
  /** They are there without the pointer over the row */
  always?: boolean;
}>();
</script>
