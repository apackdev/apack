<template>
  <div class="flex h-full min-w-0 flex-col overflow-hidden">
    <CodePanelHeader :icon="GitCommitVertical" title="Source control">
      <template v-if="commit" #actions>
        <Menu :items="sections">
          <IconButton :icon="ListChecks" label="Sections" />
        </Menu>
        <IconButton
          :icon="RefreshCw"
          label="Refresh"
          :loading="commit.data.isStatusAwaited"
          @click="send({ type: 'commit.REFRESH_STATUS' })"
        />
      </template>
    </CodePanelHeader>

    <EmptyState
      v-if="commit?.data.failure?.code === 'not-a-repository'"
      :icon="GitBranch"
      title="No Git repository"
      text="Open a folder with a Git repository to use source control."
    />
    <NoDirectoryState v-else-if="!code.data.baseDirectory" />
    <!-- What there is is shown at its height, and the changes in what is left. Where that is too little for them, all of it scrolls -->
    <div v-else class="flex min-h-0 flex-1 flex-col overflow-y-auto">
      <BranchBar />
      <Notices />
      <Failure />
      <Composer />
      <div class="min-h-48 flex-1 overflow-y-auto"><ChangesList /></div>
      <CommitLogSection v-if="isShown('commits')" />
      <StashSection v-if="isShown('stashes')" />
      <WorktreeSection v-if="isShown('worktrees')" />
    </div>
  </div>
</template>

<script setup lang="ts">
import { GitBranch, GitCommitVertical, ListChecks, RefreshCw } from 'lucide-vue-next';
import EmptyState from '@apackdev/ui/design/EmptyState';
import IconButton from '@apackdev/ui/design/IconButton';
import Menu from '@apackdev/ui/design/Menu';
import { useSectionsMenu } from '../../composables/useSectionsMenu.ts';
import CodePanelHeader from '../CodePanelHeader.vue';
import NoDirectoryState from '../NoDirectoryState.vue';
import BranchBar from './BranchBar.vue';
import ChangesList from './ChangesList.vue';
import CommitLogSection from './CommitLogSection.vue';
import Composer from './Composer.vue';
import Failure from './Failure.vue';
import Notices from './Notices.vue';
import StashSection from './StashSection.vue';
import type { Section } from './state.ts';
import { useCommit } from './useCommit.ts';
import WorktreeSection from './WorktreeSection.vue';

/** Source control over the folder that is open: its branch, what is to be known of it, a commit, the changes, and the log, stashes and worktrees */
const { code, commit, send } = useCommit();
const sections = useSectionsMenu();
const isShown = (section: Section) => commit.value?.data.sections.includes(section) === true;

// Read again as it is opened, and its lists by the parts that show them: a watch may have missed what changed
send({ type: 'commit.REFRESH_STATUS' });
</script>
