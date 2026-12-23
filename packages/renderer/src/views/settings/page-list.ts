import { computed, type Component } from 'vue';
import { Briefcase, CircleHelp, Database, FileJson, KeyRound, Package, Puzzle, SlidersHorizontal, User } from 'lucide-vue-next';
import { useShell, type AppSettingsPage } from '@apackdev/sdk/fe';
import { settingsTargetPath, type SettingsTarget } from '@apackdev/sdk/types';
import { useWindowSettingsSnapshot } from '@/runtime/settings';
import type { DrawnSettings } from './forms';
import Application from './pages/Application.vue';
import YourData from './pages/data/YourData.vue';
import Help from './pages/Help.vue';
import Owner from './pages/Owner.vue';
import Personal from './pages/Personal.vue';
import Projects from './pages/Projects.vue';
import Providers from './pages/Providers.vue';
import SettingsJson from './pages/SettingsJson.vue';

/** A page of Settings, as the list of them names it and a search finds it */
export interface SettingsPageEntry {
  /** What `openSettings` calls it */
  id: string;
  title: string;
  description?: string;
  icon: Component;
  /** Draws it, given its title and its description */
  page: Component;
  /** What else that is given */
  props?: Record<string, unknown>;
  /** Tells it from another of the same title */
  detail?: string;
  /** What it is found by beside its title and its description */
  words?: string;
  /** The settings that are drawn on it, among which a search looks too */
  settings?: DrawnSettings;
  /** Whether it can be read while the settings can't */
  standsAlone?: boolean;
  /** The surface of the feature whose settings they are */
  surface?: string;
}

/** The pages under one heading */
export interface SettingsPageGroup {
  title: string;
  pages: SettingsPageEntry[];
}

const APP = { kind: 'app' } as const;

/** The app's own pages, in their order. One more is an entry here, under its name in `AppSettingsPage` */
const APP_PAGES: Record<AppSettingsPage, Omit<SettingsPageEntry, 'id'>> = {
  application: {
    title: 'Application',
    description: 'How the app looks, its shortcuts, what the toolbar shows, and what is kept on this device.',
    icon: SlidersHorizontal,
    page: Application,
    settings: { target: APP, fields: ['appearance', 'hotkeys'] },
    words: 'surfaces show hide developer logs database import pack content clear app cache',
  },
  providers: {
    title: 'Providers',
    description: 'The tools and the API keys that the app works with.',
    icon: KeyRound,
    page: Providers,
    words: 'command-line tools claude code codex git secrets anthropic openai google groq mistral cohere custom keys',
  },
  projects: {
    title: 'Projects',
    description: 'The directories you work in. A project can hold several.',
    icon: Briefcase,
    page: Projects,
    words: 'folders colors',
  },
  personal: {
    title: 'Personal',
    description: 'Your name and how to reach you, for workflows that use them. Stored only on this device.',
    icon: User,
    page: Personal,
    settings: { target: APP, fields: ['personal'] },
  },
  data: {
    title: 'Your data',
    description: 'Everything the app keeps, to back up, to restore or to erase.',
    icon: Database,
    page: YourData,
    words: 'backup export import reset delete everything start over database folder',
  },
  json: {
    title: 'JSON',
    description: 'Every setting at once, as it is stored. What doesn’t fit is marked as you type.',
    icon: FileJson,
    page: SettingsJson,
  },
  help: {
    title: 'Help',
    description: 'The guides that the app and your packs bring.',
    icon: CircleHelp,
    page: Help,
    words: 'articles questions discord community',
    standsAlone: true,
  },
};

const appPages = Object.entries(APP_PAGES).map(([id, entry]) => ({ id, ...entry }));

/** All pages there are now: the app's own, and one for each feature and each group that a pack declares settings of */
export function useSettingsPages() {
  const snapshot = useWindowSettingsSnapshot();
  const { surfaces } = useShell();

  const groups = computed((): SettingsPageGroup[] => {
    const { features = {}, packs = {} } = snapshot.value?.catalog ?? {};
    const ownerPage = (target: SettingsTarget, { title, description }: { title?: string; description?: string }, icon: Component) => {
      const path = settingsTargetPath(target);
      return { id: path.join('/'), title: title ?? path.at(-1)!, description, icon, page: Owner, props: { target }, settings: { target } };
    };
    const owners = [
      {
        title: 'Features',
        pages: Object.entries(features).map(([ref, definition]) => {
          const featureRef = ref as `${string}/${string}`;
          const surface = surfaces.value.find(({ id }) => id === ref);
          return { ...ownerPage({ kind: 'feature', featureRef }, definition, surface?.icon ?? Puzzle), surface: surface?.id };
        }),
      },
      {
        title: 'Packs',
        pages: Object.entries(packs).flatMap(([packId, groups]) =>
          Object.entries(groups).map(([groupId, definition]) => ownerPage({ kind: 'pack', packId, groupId }, definition, Package)),
        ),
      },
    ];
    const titles = owners.flatMap(({ pages }) => pages.map(({ title }) => title));
    const isTaken = (title: string) => titles.indexOf(title) !== titles.lastIndexOf(title);
    return [
      { title: 'App', pages: appPages },
      ...owners.map(({ title, pages }) => ({
        title,
        // Whose it is, by the pack's id: the first part of a feature's ref, and of a group's
        pages: pages.map((page) => (isTaken(page.title) ? { ...page, detail: page.id.split('/')[1] } : page)),
      })),
    ].filter(({ pages }) => pages.length > 0);
  });
  return { groups, pages: computed(() => groups.value.flatMap(({ pages }) => pages)) };
}
