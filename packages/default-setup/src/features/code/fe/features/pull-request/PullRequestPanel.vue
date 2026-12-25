<template>
  <div class="flex h-full min-w-0 flex-col overflow-hidden">
    <CodePanelHeader :icon="GitPullRequest" title="Pull request">
      <template v-if="open" #actions>
        <IconButton :icon="RefreshCw" label="Refresh" :loading="isReading" @click="refresh" />
      </template>
    </CodePanelHeader>

    <EmptyState
      v-if="failure?.code === 'not-a-repository'"
      :icon="GitPullRequest"
      title="No Git repository"
      text="Open a folder with a Git repository to create and view pull requests."
    />
    <NoDirectoryState v-else-if="!code.data.baseDirectory" />
    <template v-else-if="open">
      <AccessNotice />
      <div v-if="isWritten || isDetailed" class="shrink-0 border-b border-line p-1.5">
        <RowButton :icon="ArrowLeft" @click="send({ type: 'pr.VIEW_FILES' })">Back to files</RowButton>
      </div>
      <PRTopRow v-else />

      <CreatePRForm v-if="isWritten" />
      <template v-else-if="isDetailed">
        <PRInfo />
        <PRActionBar />
      </template>
      <PRComparison v-else-if="comparison && files" :comparison="comparison" :files="files" />
      <LoadState v-else-if="isReading || failure" what="the changes" :of="{ error: failure?.message, refresh }" />

      <!-- Where nothing else is there, why it isn't is said in its place -->
      <div v-if="failure && (isWritten || isDetailed || files)" class="mt-auto shrink-0 p-1.5">
        <Banner tone="danger" inset>
          {{ failure.message }}
          <template #actions>
            <IconButton :icon="X" label="Dismiss" size="sm" class="ml-auto" @click="send({ type: 'pr.DISMISS_ERROR' })" />
          </template>
        </Banner>
      </div>
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { ArrowLeft, GitPullRequest, RefreshCw, X } from 'lucide-vue-next';
import { within } from '@apackdev/state';
import Banner from '@apackdev/ui/design/Banner';
import EmptyState from '@apackdev/ui/design/EmptyState';
import IconButton from '@apackdev/ui/design/IconButton';
import LoadState from '@apackdev/ui/design/LoadState';
import RowButton from '@apackdev/ui/design/RowButton';
import CodePanelHeader from '../CodePanelHeader.vue';
import NoDirectoryState from '../NoDirectoryState.vue';
import AccessNotice from './AccessNotice.vue';
import CreatePRForm from './CreatePRForm.vue';
import PRActionBar from './PRActionBar.vue';
import PRComparison from './PRComparison.vue';
import PRInfo from './PRInfo.vue';
import PRTopRow from './PRTopRow.vue';
import { usePullRequest } from './usePullRequest.ts';

/** The pull request of the branch that is checked out, or one picked from the list: what it changes, what it says, and one being written */
const { code, open, comparison, send } = usePullRequest();

const isWritten = computed(() => Boolean(open.value && within(open.value, 'open.create')));
const isDetailed = computed(() => Boolean(open.value && within(open.value, 'open.selected.detail')));
const files = computed(() => comparison.value && open.value?.data.compared[comparison.value.key]?.files);
/** What went wrong last, unless the notice over all of it says that already */
const failure = computed(() => {
  if (!open.value) return null;
  const { failure: last, access } = open.value.data;
  return access && access !== 'ok' && access.message === last?.message ? null : last;
});

/** Whether anything that is shown here is being read */
const isReading = computed(() => {
  if (!open.value) return false;
  const { access, branchPR, base, pick, refresh, compare } = open.value.pending;
  return access || branchPR || base || pick || refresh || Boolean(comparison.value && compare[comparison.value.key]);
});
const refresh = () => send({ type: 'pr.REFRESH' });
</script>
