<template>
  <div class="h-full min-h-0" :data-contribution-owner="owner" :data-contribution-area="area">
    <EmptyState v-if="failure" key="failure" role="alert" title="Something went wrong here" :text="failure.message">
      <Button :disabled="!eligible" @click="retry">Try again</Button>
      <!-- For one that could not be loaded, which a page has no second try at -->
      <Button variant="ghost" @click="reloadWindow">Reload window</Button>
    </EmptyState>
    <div v-else-if="eligible" :key="`view-${attempt}`" class="h-full min-h-0"><slot /></div>
    <EmptyState v-else title="This view is no longer available" />
  </div>
</template>

<script setup lang="ts">
import { computed, onErrorCaptured, onScopeDispose, provide, ref, shallowRef, watch } from 'vue';
import { HOST_PACK_ID } from '@apackdev/sdk/define';
import { _OWNER } from '@apackdev/sdk/fe';
import Button from '@apackdev/ui/design/Button';
import EmptyState from '@apackdev/ui/design/EmptyState';
import { isRecoverableMonacoError } from '@apackdev/ui/monaco/errors';
import { fePacks } from '@/runtime/packs';
import { windowCatalog } from '@/runtime/catalog';
import { reportRendererError } from '@/boot/errors';
import { currentFrontendIdentity } from './contribution-owner.ts';

const props = defineProps<{
  packId: string;
  owner: string;
  area: string;
  current: () => boolean;
  resetKey?: string;
}>();
provide(_OWNER, () => props.owner);
const revision = shallowRef(0);
onScopeDispose(
  fePacks.onChanged((packId) => {
    if (packId === props.packId) revision.value++;
  }),
);
onScopeDispose(
  windowCatalog.subscribe(() => {
    revision.value++;
  }),
);
const identity = computed(() => {
  void revision.value;
  return currentFrontendIdentity(props.packId);
});
const eligible = computed(() => !!identity.value && props.current());
const failure = shallowRef<{ message: string; identity: typeof identity.value }>();
const attempt = ref(0);
watch(
  [identity, () => props.owner, () => props.resetKey],
  () => {
    failure.value = undefined;
    attempt.value++;
  },
  { flush: 'sync' },
);
onErrorCaptured((error, _instance, info) => {
  if (isRecoverableMonacoError(error)) return false;
  if (props.packId === HOST_PACK_ID) return;
  failure.value = { message: error instanceof Error ? error.message : String(error), identity: identity.value };
  reportRendererError('pack.component', error, { packId: props.packId, owner: props.owner, area: props.area, info }, false);
  return false;
});
const reloadWindow = () => window.electronAPI?.apiStatus.reload();
function retry() {
  if (!failure.value || !props.current() || !identity.value || currentFrontendIdentity(props.packId) !== failure.value.identity) return;
  failure.value = undefined;
  attempt.value++;
}
</script>
