<script setup lang="ts">
import { useSettingsDraft } from '@apackdev/sdk/fe';
import type { SettingUpdate } from '@apackdev/sdk/types';
import type { Held } from '@apackdev/sdk/define';
import type { assistant } from '../../settings.ts';

const props = defineProps<{ settings: Held<typeof assistant> }>();
const emit = defineEmits<{ 'update-setting': [SettingUpdate<Held<typeof assistant>>] }>();
const name = useSettingsDraft(() => props.settings.name);
</script>

<template>
  <label>
    Fixture assistant name
    <input v-model="name" @change="emit('update-setting', { path: ['name'], value: name })" />
  </label>
</template>
