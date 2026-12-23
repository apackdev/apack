<template>
  <Example of="Badge" stacked>
    <div class="flex flex-wrap gap-2">
      <Badge v-for="tone in TONES" :key="tone" :tone="tone">{{ tone }}</Badge>
      <Badge tone="success" :icon="Check">Passed</Badge>
    </div>
    <div class="flex flex-wrap gap-2">
      <Badge v-for="tag in TAGS" :key="tag" :tag="tag">tag {{ tag }}</Badge>
      <Badge color="#b45309">its own color</Badge>
      <Badge :tag="4" remove-label="Remove garden">garden</Badge>
    </div>
  </Example>
  <Example of="Kbd"><Kbd shortcut="cmd+shift+p" /><Kbd shortcut="alt+up" /><Kbd shortcut="enter" /></Example>
  <Example of="Highlight" stacked>
    <p><Highlight text="Water the garden, then the garden shed" query="garden" /></p>
    <p><Highlight text="Marked by where it is" :ranges="[[0, 6]]" /></p>
  </Example>
  <Example of="Spinner"> <Spinner size="sm" label="Loading" /><Spinner label="Loading" /><Spinner size="lg" label="Loading" /> </Example>
</template>

<script setup lang="ts">
import { Check } from 'lucide-vue-next';
import Badge from '@apackdev/ui/design/Badge';
import Highlight from '@apackdev/ui/design/Highlight';
import Kbd from '@apackdev/ui/design/Kbd';
import Spinner from '@apackdev/ui/design/Spinner';
import Example from './Example.vue';

const TONES = ['neutral', 'accent', 'success', 'warning', 'danger', 'info'] as const;
const TAGS = [1, 2, 3, 4, 5, 6, 7, 8, 9] as const;
</script>
