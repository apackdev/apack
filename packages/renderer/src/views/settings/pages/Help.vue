<template>
  <SettingsPage :title="title" :description="isIndex ? description : undefined" data-testid="help-reader">
    <template #actions>
      <IconButton v-if="!isIndex || help.history.length > 0" :icon="ArrowLeft" label="Back" @click="send({ type: 'HELP.BACK' })" />
    </template>

    <div class="flex flex-wrap items-center gap-2">
      <SearchBox
        class="min-w-48 flex-1"
        label="Search help"
        :model-value="help.query"
        @update:model-value="(query) => send({ type: 'HELP.SEARCH', query })"
      />
      <Select
        class="w-56"
        label="Filter help by feature"
        hide-label
        :options="[{ value: '', label: 'All features' }, ...features]"
        :model-value="feature"
        @update:model-value="(ref) => openHelp(splitRef(ref))"
      />
    </div>
    <p v-for="problem in help.catalog.problems" :key="problem.packId" role="alert" class="text-sm text-warning">
      {{ problem.packId }}: {{ problem.message }}
    </p>

    <p v-if="help.loading" role="status" class="text-sm text-fg-muted">Loading help…</p>
    <article v-else-if="article" class="min-w-0">
      <p class="text-xs text-fg-subtle">{{ article.packName }}</p>
      <h3 class="mb-4 text-lg font-semibold text-fg" data-testid="help-article-title">{{ article.title }}</h3>
      <TiptapEditor mode="viewer" variant="chat" :model-value="article.body" :open-viewer-link="follow" />
    </article>
    <EmptyState
      v-else-if="help.target.articleId"
      :icon="FileX"
      title="This article is gone"
      text="Its pack may be disabled, removed or updated since."
    >
      <Button @click="openHelp()">Browse all help</Button>
    </EmptyState>
    <EmptyState
      v-else-if="found.length === 0"
      :icon="SearchX"
      :title="help.query.trim() ? `Nothing matches “${help.query.trim()}”` : 'There are no articles here'"
    />
    <template v-else>
      <Section v-for="[packName, articles] in byPack" :key="packName" :title="packName" frame="none">
        <ul class="-mx-2">
          <li v-for="{ packId, id, title: name } in articles" :key="id">
            <RowButton :icon="FileText" @click="send({ type: 'HELP.READ', packId, articleId: id })">
              <Highlight :text="name" :query="help.query" />
            </RowButton>
          </li>
        </ul>
      </Section>
    </template>

    <footer class="mt-auto border-t border-line pt-4 text-xs text-fg-subtle">
      <Button variant="link" tone="accent" @click="openLink(DISCORD_URL)">Join our Discord community</Button>
      <p class="mt-1">
        Developed in memory of <Button variant="link" tone="accent" @click="openLink(MEMORIAL_URL)">Kathie Lovett Ulrich</Button>
      </p>
    </footer>
  </SettingsPage>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { ArrowLeft, FileText, FileX, SearchX } from 'lucide-vue-next';
import { useHostState } from '@apackdev/host/fe';
import { openHelp, openLink, useShell } from '@apackdev/sdk/fe';
import { splitRef } from '@apackdev/sdk/ids';
import TiptapEditor from '@apackdev/ui/components/tiptap/TiptapEditor';
import Button from '@apackdev/ui/design/Button';
import EmptyState from '@apackdev/ui/design/EmptyState';
import Highlight from '@apackdev/ui/design/Highlight';
import IconButton from '@apackdev/ui/design/IconButton';
import RowButton from '@apackdev/ui/design/RowButton';
import SearchBox from '@apackdev/ui/design/SearchBox';
import Section from '@apackdev/ui/design/Section';
import Select from '@apackdev/ui/design/Select';
import { DISCORD_URL, MEMORIAL_URL } from '@/views/settings/constants';
import SettingsPage, { type PageHeading } from '@/views/settings/SettingsPage.vue';

/** The guides that the installed packs bring, whether they run or not */
defineProps<PageHeading>();

const { surfaces } = useShell();
const { state, send } = useHostState('settings');
const help = computed(() => state.value.data.help);

const article = computed(() =>
  help.value.catalog.articles.find(({ packId, id }) => packId === help.value.target.packId && id === help.value.target.articleId),
);
const isIndex = computed(() => !help.value.target.articleId);

const found = computed(() => {
  const { catalog, target, query } = help.value;
  const words = query.trim().toLocaleLowerCase();
  return catalog.articles.filter(
    ({ packId, features, title, body }) =>
      (!target.packId || packId === target.packId)
      && (!target.featureId || features?.includes(target.featureId))
      && (!words || `${title}\n${body}`.toLocaleLowerCase().includes(words)),
  );
});
const byPack = computed(() => Map.groupBy(found.value, ({ packName }) => packName));

const features = computed(() => {
  const labels = new Map(surfaces.value.map(({ id, label }) => [id as string, label]));
  const named = help.value.catalog.articles.flatMap(({ packId, packName, features = [] }) =>
    features.map((featureId) => [`${packId}/${featureId}`, `${packName} · ${labels.get(`${packId}/${featureId}`) ?? featureId}`] as const),
  );
  return [...new Map(named)].map(([value, label]) => ({ value, label })).sort((a, b) => a.label.localeCompare(b.label));
});
const feature = computed(() => {
  const { packId, featureId } = help.value.target;
  return featureId ? `${packId}/${featureId}` : '';
});

/** An article names another by a link of its own, and anything else as a page of the web does */
function follow(href: string) {
  const url = new URL(href, window.location.href);
  if (url.hostname === 'help.apack.invalid') {
    const [packId, ...id] = url.pathname.slice(1).split('/').map(decodeURIComponent);
    send({ type: 'HELP.READ', packId, articleId: id.join('/') });
  } else if (['https:', 'http:', 'mailto:'].includes(url.protocol)) openLink(url.href);
}
</script>
