<script setup lang="ts">
import type { NodeBase } from '@apackdev/sdk';
import BaseForm from '@apackdev/ui/components/BaseForm';

defineProps<{ node: NodeBase; resources?: Record<string, unknown[] | undefined> }>();
defineEmits<{ 'update-node': [changes: Record<string, unknown>]; 'close': [] }>();
</script>

<template>
  <BaseForm :node="node" @update-node="$emit('update-node', $event)" @close="$emit('close')">
    <p class="text-xs text-fg-muted">What __LABEL__ can be set to goes here.</p>
  </BaseForm>
</template>
