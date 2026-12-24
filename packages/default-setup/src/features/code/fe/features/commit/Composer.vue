<template>
  <div class="shrink-0 space-y-2 border-b border-line px-3 py-2">
    <div class="flex items-center gap-1">
      <Menu :items="stashing">
        <IconButton
          :icon="MoreVertical"
          label="More actions"
          size="sm"
          :disabled="files.length === 0 && !isStashing"
          :loading="isStashing"
        />
      </Menu>
      <span class="min-w-0 flex-1 text-sm text-fg-muted" aria-hidden="true">{{ isGenerating ? 'Generating…' : 'Commit message' }}</span>
      <IconButton :icon="Sparkles" label="Generate commit message" size="sm" :loading="isGenerating" @click="send({ type: 'GENERATE' })" />
    </div>

    <TextArea
      :model-value="message"
      label="Commit message"
      hide-label
      :placeholder="status?.branch ? `Message (on ${status.branch})` : 'Message'"
      :rows="4"
      :max-rows="9"
      :readonly="isGenerating"
      data-testid="commit-message"
      @update:model-value="send({ type: 'TYPED', message: $event })"
      @keydown.enter="commitByKey"
    />

    <!-- The trailers git reads at the end of the message. Those the settings name are left out of what is committed -->
    <ul v-if="trailers.length > 0" class="flex flex-wrap gap-1" aria-label="Message trailers">
      <li v-for="(trailer, index) in trailers" :key="`${index} ${trailer.key}`" class="flex min-w-0 max-w-full" data-commit-trailer>
        <Tooltip :text="`${trailer.key}: ${trailer.value}${isRemoved(trailer) ? ' — removed on commit (Settings → Source control)' : ''}`">
          <Badge :remove-label="`Remove ${trailer.key} from the message`" @remove="send({ type: 'REMOVE_TRAILER', trailer })">
            <span :class="isRemoved(trailer) && 'line-through'">{{ trailer.key }}: {{ trailer.value }}</span>
            <template v-if="isRemoved(trailer)"> removed on commit</template>
          </Badge>
        </Tooltip>
      </li>
    </ul>

    <div class="space-y-1">
      <!-- With nothing staged there is nothing to commit, and what there is to do is to push or to pull -->
      <template v-if="toSync && staged.length === 0">
        <Button variant="solid" tone="accent" class="w-full" :loading="isPushing || remotes?.pending.pull" @click="sync">
          {{ syncing }}
        </Button>
        <!-- One waiting on the network can be stopped: what it leaves is the checkout as it was -->
        <Button v-if="isPushing" size="sm" class="w-full" data-testid="stop-push" @click="sendRemotes({ type: 'STOP_PUSH' })">
          Stop pushing
        </Button>
      </template>
      <Button
        v-else
        variant="solid"
        tone="accent"
        class="w-full"
        :disabled="!canCommit"
        :title="whyNot.commit"
        data-testid="commit-button"
        @click="commit"
        >Commit</Button
      >
      <Button
        v-if="hasCommits && !isPushing"
        variant="ghost"
        size="sm"
        class="w-full"
        :disabled="Boolean(status?.operation) || isCommitting"
        title="Add the staged changes to the last commit, and replace its message if you typed one"
        data-testid="amend-button"
        @click="send({ type: 'AMEND' })"
        >Amend last commit</Button
      >
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { Archive, MoreVertical, Sparkles } from 'lucide-vue-next';
import type { Trailer } from '@apackdev/git';
import type { Read } from '@apackdev/state';
import Badge from '@apackdev/ui/design/Badge';
import Button from '@apackdev/ui/design/Button';
import IconButton from '@apackdev/ui/design/IconButton';
import Menu, { type MenuItem } from '@apackdev/ui/design/Menu';
import TextArea from '@apackdev/ui/design/TextArea';
import Tooltip from '@apackdev/ui/design/Tooltip';
import { formatCount } from '@apackdev/ui/format';
import { useSettings, useState } from '#generated/fe.ts';
import { useCommit } from './useCommit.ts';

/** The message being written, and what is done with it or, with nothing to commit, with the remote */
const { status, files, staged, whyNot, progressOf, part } = useCommit();
const { state: composer, send } = useState(() => part('composer'));
const { state: history } = useState(() => part('history'));
const { state: remotes, send: sendRemotes } = useState(() => part('remotes'));
const { state: stashes, send: sendStashes } = useState(() => part('stashes'));
const { value: settings } = useSettings('sourceControl');

const message = computed(() => composer.value?.data.message ?? '');
const trailers = computed(() => composer.value?.data.trailers ?? []);
const isGenerating = computed(() => composer.value?.pending.generate === true);
const isStashing = computed(() => stashes.value?.pending.stash === true);
const isCommitting = computed(() => Boolean(composer.value?.pending.commit || composer.value?.pending.amend));
const isPushing = computed(() => remotes.value?.pending.push === true);
const hasCommits = computed(() => (history.value?.data.commits.length ?? 0) > 0);

/** By its key, whatever its case, as git reads one */
const isRemoved = ({ key }: Read<Trailer>) =>
  settings.value?.trailersRemovedOnCommit.some((removed) => removed.toLowerCase() === key.toLowerCase()) === true;

const canCommit = computed(() => message.value.trim() !== '' && staged.value.length > 0 && !whyNot.value.commit && !isCommitting.value);

function commit() {
  if (canCommit.value) send({ type: 'COMMIT' });
}

/** Cmd+Enter or Ctrl+Enter commits where the button could be pressed. Enter alone is a new line, or the word being composed */
function commitByKey(event: KeyboardEvent) {
  if (event.isComposing || !(event.metaKey || event.ctrlKey) || event.shiftKey || event.altKey) return;
  event.preventDefault();
  commit();
}

/** What there is to do with the remote, with how many commits: `null` publishes the branch */
const toSync = computed((): { type: 'PUSH' | 'PULL'; commits: number | null } | undefined => {
  if (!status.value) return undefined;
  const { hasUpstream, commitsAhead, commitsBehind } = status.value;
  if (!hasUpstream) return { type: 'PUSH', commits: null };
  if (commitsAhead > 0) return { type: 'PUSH', commits: commitsAhead };
  return commitsBehind > 0 ? { type: 'PULL', commits: commitsBehind } : undefined;
});
const syncing = computed(() => {
  if (isPushing.value) return `Pushing${progressOf('push')}`;
  if (remotes.value?.pending.pull) return `Pulling${progressOf('pull')}`;
  if (!toSync.value) return '';
  const { type, commits } = toSync.value;
  if (commits === null) return 'Publish branch';
  return type === 'PUSH' ? `Push (${formatCount(commits, 'commit')})` : `Pull (${formatCount(commits, 'commit')} behind)`;
});
function sync() {
  if (toSync.value) sendRemotes(toSync.value);
}

function stash(stagedOnly: boolean) {
  // Read as it is pressed, so that the message stashed under is the one taken from the box
  sendStashes({ type: 'STASH', message: message.value || undefined, stagedOnly, takesMessage: message.value !== '' });
}
const stashing = computed((): MenuItem[] => [
  { label: 'Stash all changes', icon: Archive, run: () => stash(false) },
  { label: 'Stash staged changes', icon: Archive, disabled: staged.value.length === 0, run: () => stash(true) },
]);
</script>
