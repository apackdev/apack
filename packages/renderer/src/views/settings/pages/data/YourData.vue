<template>
  <SettingsPage v-bind="$props">
    <BackUp
      v-model:folder="folder"
      v-model:name="name"
      v-model:with-run-history="withRunHistory"
      :doing="doing"
      :end="work.data?.backup"
      :refusal="refusal"
      @back-up="backUp({ name, withRunHistory })"
    />
    <RestoreBackup :doing="doing" :end="work.data?.restore" :made-at="work.data?.backup?.at" @restore="restore" />
    <Section title="Reset" danger>
      <ActionRow
        label="All data"
        help="Deletes your content, images and files, settings, flow run history and API keys. Installed packs are kept."
      >
        <Button
          variant="solid"
          tone="danger"
          :loading="doing === 'reset'"
          :disabled="doing !== undefined && doing !== 'reset'"
          @click="reset()"
        >
          Reset apack…
        </Button>
      </ActionRow>
      <TransferEnd :result="resultOf(work.data?.reset)" :failed="WORDS.reset.failed" :at="work.data?.reset?.at" />
    </Section>
  </SettingsPage>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import type { Outcome } from '@apackdev/state';
import { HOST, type SettingsFeature } from '@apackdev/host/fe';
import { confirm, notify, useFeature, useSurfaceDraft } from '@apackdev/sdk/fe';
import type { BackupSummary } from '@apackdev/sdk/services';
import { errorMessage } from '@apackdev/sdk/utils/pure';
import ActionRow from '@apackdev/ui/design/ActionRow';
import Button from '@apackdev/ui/design/Button';
import Section from '@apackdev/ui/design/Section';
import TransferEnd from '@apackdev/ui/components/TransferEnd';
import SettingsPage, { type PageHeading } from '@/views/settings/SettingsPage.vue';
import { restartApp } from '@/views/settings/restart';
import BackUp, { type Refusal } from './BackUp.vue';
import RestoreBackup from './RestoreBackup.vue';
import { useFolder } from './folder.ts';
import { aboutRestored, resultOf, whatRestoringLoses, WORDS, type Job } from './words.ts';

/** What is done with all of the app's data at once. The app does one thing at a time, and keeps what goes on and how it ended */
defineProps<PageHeading>();

const { view, run } = useFeature<SettingsFeature>(HOST.settings);
const work = view.dataWork();
/** What this page asked for and has no answer to: the app may not have begun it yet */
const asked = ref<Job>();
const doing = computed(() => asked.value ?? work.data?.doing);

let isGone = false;
onBeforeUnmount(() => {
  isGone = true;
});

const folder = useFolder('backup-folder');
const name = useSurfaceDraft(HOST.settings, 'backup-name', '');
const withRunHistory = useSurfaceDraft(HOST.settings, 'backup-with-run-history', false);
/** What is wrong with a field of the backup, until one of them changes */
const refusal = ref<Refusal>();
watch([folder, name], () => (refusal.value = undefined));

async function ask<End extends Outcome<unknown, { kind: string; message: string }>>(job: Job, asking: () => Promise<End>): Promise<End> {
  asked.value = job;
  try {
    return await asking();
  } finally {
    asked.value = undefined;
  }
}

/** Says how it ended in a notice, where the page can't: nobody is looking there, or the app keeps no end of it */
function tell(job: Job, outcome: Outcome<unknown, { kind: string; message: string }>, text?: string, isSeen = !isGone) {
  if (outcome.ok) {
    if (!isSeen) notify({ kind: 'success', title: WORDS[job].done, text });
    return;
  }
  const { kind, message } = outcome.failure;
  if (kind === 'failed' && isSeen) return;
  const why = kind === 'disconnected' ? "apack's backend stopped before it finished. Check your data before you try again." : message;
  notify({ kind: 'error', title: WORDS[job].failed, text: why });
}

/** Answers the folder of the backup, once it is made. `isFirst` for one that a question offered */
async function backUp(what: { name?: string; withRunHistory: boolean }, isFirst = false): Promise<string | undefined> {
  if (!folder.value.trim()) return undefined;
  refusal.value = undefined;
  const outcome = await ask('backup', () => run.exportBackup({ folder: folder.value, ...what }));
  if (outcome.ok) name.value = '';
  else if (outcome.failure.kind === 'folder' || outcome.failure.kind === 'name') {
    const { kind, message } = outcome.failure;
    refusal.value = { field: kind, message };
    return undefined;
  }
  // Whoever was asked something further down doesn't see the end of it under "Back up"
  const isSeen = !isGone && (outcome.ok || !isFirst);
  tell('backup', outcome, outcome.ok ? outcome.value : undefined, isSeen);
  return outcome.ok ? outcome.value : undefined;
}

/** What a question that destroys something offers instead: a backup of all there is, after which it is asked again */
const backUpFirst = (askAgain: (madeIn: string) => void) => ({
  label: 'Back up first',
  async run() {
    if (!folder.value.trim()) folder.value = (await window.electronAPI?.fileUtils.selectDirectory()) ?? '';
    const madeIn = await backUp({ withRunHistory: true }, true);
    if (madeIn && !isGone) askAgain(madeIn);
  },
});
const backedUpIn = (madeIn: string | undefined) => (madeIn ? `Your current data is backed up in ${madeIn}.\n\n` : '');

async function restore(from: string, backup: BackupSummary, madeIn?: string) {
  const sure = await confirm({
    title: 'Restore this backup?',
    text: `${backedUpIn(madeIn)}${whatRestoringLoses(backup)}`,
    action: 'Restore',
    danger: true,
    instead: madeIn ? undefined : backUpFirst((folder) => void restore(from, backup, folder)),
  });
  if (!sure) return;
  const begin = (skipUnknownDatabases: boolean) => ask('restore', () => run.importBackup({ folder: from, skipUnknownDatabases }));
  let outcome = await begin(false);
  if (!outcome.ok && outcome.failure.kind === 'unknown-databases') {
    const withoutThem = await confirm({
      title: 'Restore without some of the data?',
      text: `This backup was made by a newer version of apack. It also contains ${outcome.failure.databases.join(', ')}, which this version can't restore. Nothing has been changed yet.`,
      action: 'Restore the rest',
      danger: true,
    });
    if (!withoutThem) return;
    outcome = await begin(true);
  }
  tell('restore', outcome, outcome.ok ? aboutRestored(outcome.value).join(' ') : undefined);
}

async function reset(madeIn?: string) {
  const sure = await confirm({
    title: 'Erase everything in apack?',
    text: `${backedUpIn(madeIn)}This deletes your content, images and files, settings, flow run history and API keys. Backups never include API keys. Installed packs are kept. apack then restarts. This can't be undone.`,
    action: 'Erase everything',
    danger: true,
    instead: madeIn ? undefined : backUpFirst((folder) => void reset(folder)),
  });
  if (!sure) return;
  const outcome = await ask('reset', () => run.resetApp());
  if (!outcome.ok) return tell('reset', outcome);
  try {
    await restartApp();
  } catch (error) {
    notify({ kind: 'warning', title: 'Everything was erased', text: errorMessage(error) });
  }
}
</script>
