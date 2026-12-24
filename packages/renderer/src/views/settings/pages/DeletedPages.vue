<template>
  <p v-if="count > 0" class="text-fg-muted">
    {{ count === 1 ? 'One page it brings is' : `${formatCount(count, 'page')} it brings are` }} deleted.
    <Button variant="link" tone="accent" :disabled="isBusy" @click="bringBack">Bring {{ count === 1 ? 'it' : 'them' }} back</Button>
  </p>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { _askOver } from '@apackdev/sdk/events';
import { getDesignated, untypedUseView } from '@apackdev/sdk/fe';
import Button from '@apackdev/ui/design/Button';
import { formatCount } from '@apackdev/ui/format';
import { windowTransport } from '@/transport';
import type { useAttempts } from './attempts';

/**
 * The pages a pack brings that the user deleted, which come back from here. Whoever draws it sees to it that a feature has the
 * role `pages`: it is the one that keeps them
 */
const props = defineProps<{
  pack: { id: string; name: string };
  attempt: ReturnType<typeof useAttempts>['attempt'];
}>();

const pages = getDesignated('pages');
const deleted = untypedUseView<Record<string, number>>(pages, 'deletedOfPacks');
const count = computed(() => deleted.data?.[props.pack.id] ?? 0);

const isBusy = ref(false);
async function bringBack() {
  isBusy.value = true;
  await props.attempt(`Couldn’t bring back the pages of ${props.pack.name}`, async () => {
    const outcome = await _askOver(windowTransport, pages, 'restoreShipped', { pack: props.pack.id });
    if (!outcome.ok) throw new Error(outcome.failure.message);
  });
  isBusy.value = false;
}
</script>
