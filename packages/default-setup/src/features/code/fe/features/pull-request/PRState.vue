<template>
  <Badge v-if="pr.state === 'MERGED'" :tag="3">Merged</Badge>
  <Badge v-else-if="pr.state === 'CLOSED'" tone="danger">Closed</Badge>
  <Badge v-else-if="pr.isDraft">Draft</Badge>
  <Badge v-else tone="success">Open</Badge>
</template>

<script setup lang="ts">
import type { Read } from '@apackdev/state';
import Badge from '@apackdev/ui/design/Badge';
import type { GhPullRequest } from '#features/pullRequests/be/types.ts';

/** How a pull request stands */
defineProps<{ pr: Read<Pick<GhPullRequest, 'state' | 'isDraft'>> }>();
</script>
