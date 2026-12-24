<template>
  <Button variant="ghost" :loading="sending === 'nothing'" :disabled="typeof sending === 'object'">Stop without answering</Button>
</template>

<script setup lang="ts">
import Button from '@apackdev/ui/design/Button';
import type { Sending } from './answering.ts';

/** Ends the turn that asks: it can't go on without what it asked for */
defineProps<{ sending?: Sending }>();
</script>
