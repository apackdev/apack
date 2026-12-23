<template>
  <Badge v-if="origin === 'edited'" tone="info">Edited</Badge>
  <Badge v-else-if="origin === 'shipped'">Built in</Badge>
</template>

<script setup lang="ts">
import Badge from '@apackdev/ui/design/Badge';
import type { ScriptItem } from '../model/items.ts';

/** Where a script or a flow is from. One of the user's own needs no word for it */
defineProps<{ origin: ScriptItem['origin'] }>();
</script>
