<template>
  <ConfirmationDialog
    :model-value="true"
    :title="`Install ${name}?`"
    description="A link opened outside apack asked for this pack. Packs run with the same access to your files and accounts as you have, so install only from publishers you trust."
    confirm-text="Install"
    variant="warning"
    @confirm="emit('confirm')"
    @cancel="emit('decline')"
  >
    <dl class="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm" data-testid="install-review">
      <template v-for="fact in facts" :key="fact.label">
        <dt class="text-neutral-500">{{ fact.label }}</dt>
        <dd class="text-neutral-200 break-all">{{ fact.value }}</dd>
      </template>
    </dl>
  </ConfirmationDialog>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import type { PackInstallRequest } from '@apackdev/host/fe';
import ConfirmationDialog from '@apackdev/ui/design/ConfirmationDialog';

const props = defineProps<{ request: PackInstallRequest }>();
const emit = defineEmits<{ confirm: []; decline: [] }>();

const github = computed(() => {
  if (props.request.sourceKind !== 'github') return null;
  const [repository, version] = props.request.packSlug.split('@');
  const [publisher, name] = repository.split('/');
  return { repository, version, publisher, name };
});
const name = computed(() => github.value?.name ?? new URL(props.request.packSlug).pathname.split('/').pop());

const facts = computed(() => [
  ...(github.value
    ? [
        { label: 'Publisher', value: github.value.publisher },
        { label: 'Source', value: `github.com/${github.value.repository}` },
        { label: 'Version', value: github.value.version ?? 'latest release' },
      ]
    : [
        { label: 'Publisher', value: new URL(props.request.packSlug).host },
        { label: 'Source', value: props.request.packSlug },
      ]),
  ...(props.request.sha256 ? [{ label: 'Checksum', value: props.request.sha256 }] : []),
]);
</script>
