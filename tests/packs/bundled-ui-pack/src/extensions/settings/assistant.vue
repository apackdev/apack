<template>
  <label class="block max-w-lg space-y-2">
    <span>Scribbles assistant name</span>
    <input v-model="name" @change="save" class="w-full rounded border border-line bg-raised px-3 py-2" />
  </label>
</template>

<script setup lang="ts">
import { useSettingsDraft } from '@apackdev/sdk/fe';
import type { SettingUpdate } from '@apackdev/sdk/types';
import type { Held } from '@apackdev/sdk/define';
import type { assistant } from '../../settings.ts';

type Assistant = Held<typeof assistant>;
const props = defineProps<{ settings: Assistant }>();
const emit = defineEmits<{ 'update-setting': [update: SettingUpdate<Assistant>] }>();
const name = useSettingsDraft(() => props.settings.name);
const save = () => emit('update-setting', { path: ['name'], value: name.value });
</script>
