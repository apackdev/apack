<template>
  <div v-if="pr && selected" class="min-h-0 flex-1 overflow-y-auto">
    <div class="space-y-3 p-3">
      <PREditForm v-if="edit" v-model="edit" :pr="pr" @cancel="edit = null" />
      <template v-else>
        <header class="space-y-1">
          <div class="flex items-start gap-1">
            <h3 class="min-w-0 flex-1 break-words text-base font-medium text-fg">
              {{ pr.title }} <span class="font-normal text-fg-subtle">#{{ pr.number }}</span>
            </h3>
            <IconButton v-if="pr.state === 'OPEN'" :icon="Pencil" label="Edit pull request" size="sm" @click="beginEdit(pr)" />
            <IconButton :icon="ExternalLink" label="Open on GitHub" size="sm" @click="openLink(pr.url)" />
          </div>
          <PRBranches :head="pr.headRefName" :base="pr.baseRefName" />
          <div class="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-fg-subtle">
            <PRState :pr="pr" />
            <span>{{ pr.author.login }}</span>
            <span>{{ formatRelativeTime(pr.createdAt, now) }}</span>
            <Button v-if="commits.length > 0" variant="link" :aria-expanded="areCommitsShown" @click="areCommitsShown = !areCommitsShown">{{
              formatCount(commits.length, 'commit')
            }}</Button>
          </div>
        </header>

        <LoadState v-if="isReading" what="the pull request" />
        <div v-else-if="areCommitsShown && commits.length > 0" class="-mx-1.5">
          <Tooltip v-for="{ oid, messageHeadline, committedDate } in commits" :key="oid" :text="messageHeadline" side="right" repeats>
            <RowButton @click="openLink(`${pr.url}/commits/${oid}`)">
              {{ messageHeadline }}
              <template #after>{{ formatRelativeTime(committedDate, now) }}</template>
            </RowButton>
          </Tooltip>
        </div>
        <PRText v-else-if="pr.body" :text="pr.body" />
        <p v-else class="text-xs text-fg-subtle">No description</p>
      </template>
    </div>
    <PRComments v-if="selected.data.details" />
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { ExternalLink, Pencil } from 'lucide-vue-next';
import type { Read } from '@apackdev/state';
import { openLink } from '@apackdev/sdk/fe';
import { useNow } from '@apackdev/ui/composables/useNow';
import Button from '@apackdev/ui/design/Button';
import IconButton from '@apackdev/ui/design/IconButton';
import LoadState from '@apackdev/ui/design/LoadState';
import RowButton from '@apackdev/ui/design/RowButton';
import Tooltip from '@apackdev/ui/design/Tooltip';
import { formatCount, formatRelativeTime } from '@apackdev/ui/format';
import type { GhPullRequest } from '#features/pullRequests/be/types.ts';
import { editDraft, type PullRequestEdit } from './drafts.ts';
import PRBranches from './PRBranches.vue';
import PRComments from './PRComments.vue';
import PREditForm from './PREditForm.vue';
import PRState from './PRState.vue';
import PRText from './PRText.vue';
import { writtenBody } from './state.ts';
import { usePullRequest } from './usePullRequest.ts';

/** What the pull request shown says, and what is said about it */
const { pr, selected } = usePullRequest();
const now = useNow();

/** What is changed of it, which is come back to with it */
const edit = computed<PullRequestEdit | null>({
  get: () => (pr.value ? editDraft(pr.value.url).value : null),
  set: (next) => {
    if (pr.value) editDraft(pr.value.url).value = next;
  },
});
function beginEdit(of: Read<GhPullRequest>) {
  edit.value = { title: of.title, body: writtenBody(of), base: of.baseRefName };
}

/** Its details are read for the first time. Read again, what is there stays until they are */
const isReading = computed(() => !selected.value?.data.details && selected.value?.pending.refresh);

const areCommitsShown = ref(false);
/** The newest first */
const commits = computed(() => (pr.value?.commits ?? []).toReversed());
</script>
