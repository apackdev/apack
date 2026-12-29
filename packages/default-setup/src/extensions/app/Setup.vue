<template>
  <form class="overflow-y-auto" :aria-labelledby="id" @submit.prevent="start">
    <div class="mx-auto flex max-w-2xl flex-col gap-8 px-6 py-10" :inert="isStarting">
      <header>
        <h2 :id="id" class="text-xl font-semibold text-fg">Set up apack</h2>
        <p class="mt-1 text-sm text-fg-muted">Everything here is optional, and you can change it later in Settings.</p>
      </header>

      <Section
        title="Agents"
        help="apack works with the coding agents installed on this computer. If one isn't found, set its program in Settings → Agents."
        frame="lined"
      >
        <div v-for="agent in agents.data" :key="agent.id" class="flex min-w-0 items-start gap-4 px-4 py-3">
          <div class="flex min-w-0 flex-1 flex-col gap-1">
            <p class="text-sm font-medium text-fg">{{ agent.name }}</p>
            <AgentState :agent="agent" :check="checks[agent.id]" />
          </div>
          <Button
            size="sm"
            :loading="checks[agent.id] === 'checking'"
            :aria-label="`Check ${agent.name} again`"
            @click="lookAgain(agent.id)"
          >
            Check again
          </Button>
        </div>
      </Section>

      <Section
        title="Projects"
        help="The folders you work in. The first one you choose opens in Code, and new threads work there."
        frame="none"
      >
        <template v-if="selectDirectory" #actions>
          <Button size="sm" variant="ghost" :icon="FolderPlus" @click="addFolder">Add folder…</Button>
        </template>
        <OptionList
          v-if="folders.length > 0"
          label="Projects"
          multiple
          compact
          :options="folders.map(({ path }) => ({ id: path, label: nameOfFolder(path), description: path }))"
          :selected="chosen"
          @choose="(path) => toggle(chosen, path)"
        />
        <p v-else-if="isLooking" role="status" class="flex items-center gap-2 text-sm text-fg-muted">
          <Spinner size="sm" />Looking for folders your agents have worked in…
        </p>
        <p v-else class="text-sm text-fg-muted">No folders yet. Add one now or later.</p>
      </Section>

      <Section
        v-if="found.length > 0"
        title="Earlier sessions"
        help="Each session becomes a thread that continues where you left off."
        frame="none"
      >
        <OptionList
          label="Sessions to import"
          multiple
          :options="found.map(({ id: agent, name, count }) => ({ id: agent, label: formatCount(count, `${name} session`) }))"
          :selected="importing"
          @choose="(agent) => toggle(importing, agent)"
        />
      </Section>

      <Section v-if="there.length > 1" title="New threads" help="The agent that new threads start with." frame="none">
        <OptionList
          label="Agent for new threads"
          :options="there.map(({ id: agent, name }) => ({ id: agent, label: name }))"
          :selected="answering ? [answering] : []"
          @choose="(agent) => (wanted = agent)"
        />
      </Section>

      <Button type="submit" variant="solid" tone="accent" class="self-end" :loading="isStarting">Start</Button>
    </div>
  </form>
</template>

<script setup lang="ts">
import { computed, onMounted, ref, useId, watch } from 'vue';
import { FolderPlus } from 'lucide-vue-next';
import { notify } from '@apackdev/sdk/fe';
import Button from '@apackdev/ui/design/Button';
import Section from '@apackdev/ui/design/Section';
import Spinner from '@apackdev/ui/design/Spinner';
import { formatCount } from '@apackdev/ui/format';
import { useFeature, useState } from '#generated/fe.ts';
import type { FoundFolder } from '#features/agents/be/setup.ts';
import OptionList from '../blocks/input/parts/OptionList.vue';
import { useAgentChecks } from './agent-checks.ts';
import AgentState from './AgentState.vue';

/** The first time the app is opened, in place of the chat: whether the agents can be talked to, where to work, and what to take in */
const id = useId();
const { view, run } = useFeature('agents');
const { send: tellThreads } = useState('threads');

// ─── The agents ─────────────────────────────────────────────────────
const agents = view.agents();
const { checks, check } = useAgentChecks();
watch(
  () => agents.data?.map((agent) => agent.id),
  (ids) => ids?.filter((agent) => !checks[agent]).forEach((agent) => void check(agent)),
  { immediate: true },
);

const there = computed(() =>
  (agents.data ?? []).filter((agent) => {
    const now = checks[agent.id];
    return typeof now === 'object' && now.isThere;
  }),
);
const wanted = ref<string>();
/** The agent of new threads: the one that was chosen, and else the first that is there */
const answering = computed(() => wanted.value ?? there.value[0]?.id);

// ─── The folders ────────────────────────────────────────────────────
const isLooking = ref(true);
const folders = ref<FoundFolder[]>([]);
const chosen = ref<string[]>([]);
let looks = 0;
async function findFolders() {
  const look = ++looks;
  isLooking.value = true;
  const outcome = await run.findFolders();
  // One that began later knows more
  if (look !== looks) return;
  isLooking.value = false;
  if (!outcome.ok) return notify({ kind: 'error', title: "Couldn't look for your folders", text: outcome.failure.message });
  // One the user added stays
  const added = folders.value.filter(({ path }) => !outcome.value.some((folder) => folder.path === path));
  folders.value = [...added, ...outcome.value];
}
onMounted(findFolders);

/** An agent that is there by now tells of folders and sessions that nothing was known of */
async function lookAgain(agent: string) {
  await check(agent);
  await findFolders();
}

const nameOfFolder = (path: string) => path.split(/[\\/]/).filter(Boolean).at(-1) ?? path;

// Only a window of the app can ask for one: a page in a browser has no such dialog
const selectDirectory = window.electronAPI?.fileUtils.selectDirectory;
async function addFolder() {
  const path = await selectDirectory?.();
  if (!path) return;
  if (!folders.value.some((folder) => folder.path === path)) folders.value.unshift({ path, sessions: {} });
  if (!chosen.value.includes(path)) chosen.value.push(path);
}

function toggle(all: string[], each: string) {
  const at = all.indexOf(each);
  if (at < 0) all.push(each);
  else all.splice(at, 1);
}

// ─── The sessions ───────────────────────────────────────────────────
const importing = ref<string[]>([]);
/** The sessions each agent has in the folders that were chosen */
const found = computed(() => {
  const inChosen = folders.value.filter(({ path }) => chosen.value.includes(path));
  return (agents.data ?? [])
    .map((agent) => ({ ...agent, count: inChosen.reduce((sum, { sessions }) => sum + (sessions[agent.id] ?? 0), 0) }))
    .filter(({ count }) => count > 0);
});

// ─── Going ──────────────────────────────────────────────────────────
const isStarting = ref(false);
/** Takes it all in. The app goes on to the chat by itself then, where the tour begins */
async function start() {
  isStarting.value = true;
  const outcome = await run.setUp({
    folders: chosen.value,
    importFrom: found.value.map((agent) => agent.id).filter((agent) => importing.value.includes(agent)),
    agent: answering.value,
  });
  isStarting.value = false;
  if (!outcome.ok) return notify({ kind: 'error', title: "Couldn't finish setting up apack", text: outcome.failure.message });
  tellThreads({ type: 'TAKE_TOUR' });
  const { threads, failed } = outcome.value;
  if (failed > 0) {
    notify({
      kind: 'warning',
      title: `${formatCount(threads, 'session')} imported`,
      text: `${formatCount(failed, 'session')} couldn't be read.`,
    });
  } else if (threads > 0) {
    notify({ kind: 'success', title: `${formatCount(threads, 'session')} imported` });
  }
}
</script>
