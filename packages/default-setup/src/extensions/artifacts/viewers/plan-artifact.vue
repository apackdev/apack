<template>
  <DocumentCard :icon="ClipboardList" :title="artifact.title || 'Plan'" :text="notes" empty-text="This plan has no notes yet.">
    <template #about>
      <span v-if="branch" class="truncate font-mono text-xs text-fg-subtle">{{ branch }}</span>
      <span v-if="prNumber" class="shrink-0 text-xs text-fg-subtle">#{{ prNumber }}</span>
    </template>
    <!-- What was decided in the chat, which is where a plan is approved: this only shows it -->
    <template #state>
      <Badge :tone="STATUSES[status].tone">{{ STATUSES[status].label }}</Badge>
    </template>
  </DocumentCard>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { ClipboardList } from 'lucide-vue-next';
import type { ArtifactItem } from '@apackdev/sdk/artifacts';
import Badge, { type BadgeTone } from '@apackdev/ui/design/Badge';
import type { PlanArtifactContent, PlanStatus } from '#features/threads/be/types.ts';
import DocumentCard from './document-card.vue';

const props = defineProps<{
  artifact: ArtifactItem<PlanArtifactContent>;
}>();

const STATUSES: Record<PlanStatus, { label: string; tone: BadgeTone }> = {
  'draft': { label: 'Draft', tone: 'neutral' },
  'in-progress': { label: 'In progress', tone: 'accent' },
  'approved': { label: 'Approved', tone: 'success' },
  'completed': { label: 'Completed', tone: 'success' },
  'rejected': { label: 'Rejected', tone: 'danger' },
};

const status = computed<PlanStatus>(() => props.artifact.content?.status ?? 'draft');
const notes = computed(() => props.artifact.content?.notes ?? '');
const branch = computed(() => props.artifact.content?.branch ?? '');
const prNumber = computed(() => props.artifact.content?.prNumber ?? '');
</script>
