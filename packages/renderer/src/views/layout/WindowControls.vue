<template>
  <!-- A Mac draws its own three over this place -->
  <div v-if="isMac" class="w-[68px]" aria-hidden="true" />
  <div v-else class="flex h-full items-center justify-center gap-0.5">
    <IconButton v-for="{ label, icon, act } in CONTROLS" :key="label" :label="label" :icon="icon" size="sm" side="bottom" @click="act" />
  </div>
</template>

<script setup lang="ts">
import { Minus, Square, X } from 'lucide-vue-next';
import IconButton from '@apackdev/ui/design/IconButton';

const isMac = navigator.platform.toLowerCase().includes('mac');

const controls = () => window.electronAPI?.windowControls;
const CONTROLS = [
  { label: 'Minimize', icon: Minus, act: () => controls()?.minimize() },
  { label: 'Maximize', icon: Square, act: () => controls()?.maximize() },
  { label: 'Close', icon: X, act: () => controls()?.close() },
];
</script>
