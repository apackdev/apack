<template>
  <ul class="grid gap-x-6 gap-y-3 @xl:grid-cols-2">
    <li v-for="{ id, label, description, visible } in surfaces" :key="id">
      <!-- Without a way to the settings there would be none back -->
      <Checkbox
        :label="label"
        :hint="description"
        :model-value="visible"
        :disabled="id === HOST.settings"
        @update:model-value="(isShown) => setSurfaceVisible(id, isShown)"
      />
    </li>
  </ul>
</template>

<script setup lang="ts">
import { HOST } from '@apackdev/host/fe';
import { useShell } from '@apackdev/sdk/fe';
import Checkbox from '@apackdev/ui/design/Checkbox';
import { useSurfaceNavigation } from '@/views/layout/surface-navigation';

/** Every surface, those with no settings of their own too: which of them the toolbar has a button for */
const surfaces = useSurfaceNavigation();
const { setSurfaceVisible } = useShell();
</script>
