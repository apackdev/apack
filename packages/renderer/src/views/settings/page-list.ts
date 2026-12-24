import { computed, type Component } from 'vue';
import {
  Blocks,
  Briefcase,
  CircleHelp,
  Database,
  FileJson,
  Keyboard,
  KeyRound,
  Package,
  Puzzle,
  SlidersHorizontal,
  User,
} from 'lucide-vue-next';
import { useShell, type AppSettingsPage } from '@apackdev/sdk/fe';
import type { SettingsDefinition } from '@apackdev/sdk/framework';
import { resolveName, type FeatureRef } from '@apackdev/sdk/define';
import { settingsTargetPath, type SettingsTarget } from '@apackdev/sdk';
import { useWindowPacks } from '@/runtime/catalog';
import { useWindowSettingsSnapshot } from '@/runtime/settings';
import { useSettingsComponents, type DrawnSettings } from './forms.ts';
import Application from './pages/Application.vue';
import YourData from './pages/data/YourData.vue';
import Help from './pages/Help.vue';
import Owner from './pages/Owner.vue';
import Packs from './pages/Packs.vue';
import Personal from './pages/Personal.vue';
import Projects from './pages/Projects.vue';
import Providers from './pages/Providers.vue';
import SettingsJson from './pages/SettingsJson.vue';
import { useShortcutForm } from './pages/shortcuts/shortcut-form.ts';
import ShortcutForm from './pages/shortcuts/ShortcutForm.vue';
import Shortcuts from './pages/shortcuts/Shortcuts.vue';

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
  /** What else is changed on it that a search looks among: the names of what it finds, and the form that shows it, given the `query` */
  finds?: { names(query: string): string[]; form: Component };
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
const APP_PAGES: Record<Exclude<AppSettingsPage, 'packs'>, Omit<SettingsPageEntry, 'id'>> = {
  application: {
    title: 'Application',
    description: 'Appearance, notifications, the toolbar and the app cache.',
    icon: SlidersHorizontal,
    page: Application,
    settings: { target: APP, fields: ['appearance', 'attention'] },
    words: 'views show hide developer logs database import pack content clear app cache',
  },
  shortcuts: {
    title: 'Shortcuts',
    description: "Every command and its shortcut. A view's own shortcuts work only while it's open.",
    icon: Keyboard,
    page: Shortcuts,
    words: 'keyboard hotkeys keybindings',
  },
  providers: {
    title: 'Providers',
    description: 'API keys for model providers. Add a key for each account you have, and choose which one to use.',
    icon: KeyRound,
    page: Providers,
    words: 'secrets anthropic openai google groq mistral cohere',
  },
  projects: {
    title: 'Projects',
    description: 'The folders you work in. A project can have more than one folder.',
    icon: Briefcase,
    page: Projects,
    words: 'folders colors',
  },
  personal: {
    title: 'Personal',
    description: 'Your name and contact details, for flows and actions that use them. Stored only on this device.',
    icon: User,
    page: Personal,
    settings: { target: APP, fields: ['personal'] },
  },
  data: {
    title: 'Your data',
    description: 'Back up, restore or erase your data in apack.',
    icon: Database,
    page: YourData,
    words: 'backup export import reset delete everything start over database folder',
  },
  json: {
    title: 'JSON',
    description: 'All settings as JSON. Problems are marked as you type.',
    icon: FileJson,
    page: SettingsJson,
  },
  help: {
    title: 'Help',
    description: 'Guides for apack and your packs.',
    icon: CircleHelp,
    page: Help,
    words: 'articles questions discord community',
    standsAlone: true,
  },
};

const appPages = Object.entries(APP_PAGES).map(([id, entry]) => ({ id, ...entry }));

/** The packs themselves, above what they declare of settings */
const installedPacks: SettingsPageEntry = {
  id: 'packs' satisfies AppSettingsPage,
  title: 'Installed packs',
  description: "The packs that provide apack's features, including those you add.",
  icon: Blocks,
  page: Packs,
  words: 'install update replace remove restore turn off github features',
  standsAlone: true,
};

/** Whether a feature keeps all of these by itself, so that a page of them would have nothing to set */
function isKept({ schema, layout = [], form }: SettingsDefinition): boolean {
  const settings = Object.values((schema.properties ?? {}) as Record<string, { readOnly?: boolean }>);
  const isDrawnByPack = form !== undefined || layout.some((part) => 'component' in part);
  return settings.length > 0 && !isDrawnByPack && settings.every(({ readOnly }) => readOnly);
}

/** All pages there are now: the app's own, and one for each feature and each group that a pack declares settings of */
export function useSettingsPages() {
  const snapshot = useWindowSettingsSnapshot();
  const installed = useWindowPacks();
  const { surfaces } = useShell();
  const { iconOf } = useSettingsComponents();
  const { find } = useShortcutForm();
  const finds = { names: (query: string) => find(query)?.names ?? [], form: ShortcutForm };
  const ownPages = appPages.map((page) => (page.page === Shortcuts ? { ...page, finds } : page));

  const groups = computed((): SettingsPageGroup[] => {
    const { features = {}, packs = {} } = snapshot.value?.catalog ?? {};
    const ownerPage = (target: SettingsTarget, title: string, icon: Component) => ({
      id: settingsTargetPath(target).join('/'),
      title,
      icon,
      page: Owner,
      props: { target },
      settings: { target },
    });
    const descriptions = new Map(
      installed.value.flatMap(({ manifest }) =>
        Object.entries(manifest.features).map(([id, { description }]) => [resolveName(id, manifest.id), description] as const),
      ),
    );
    const featurePages = Object.entries(features)
      .filter(([, definition]) => !isKept(definition))
      .map(([ref, { title }]) => {
        const featureRef = ref as FeatureRef;
        const surface = surfaces.value.find(({ id }) => id === ref);
        const target = { kind: 'feature', featureRef } as const;
        const page = ownerPage(target, title, surface?.icon ?? iconOf(target) ?? Puzzle);
        return { ...page, description: descriptions.get(featureRef), surface: surface?.id };
      });
    const packPages = Object.entries(packs).flatMap(([packId, groups]) =>
      Object.entries(groups).map(([groupId, { title }]) => ownerPage({ kind: 'pack', packId, groupId }, title, Package)),
    );
    const titles = [...featurePages, ...packPages].map(({ title }) => title);
    const isTaken = (title: string) => titles.indexOf(title) !== titles.lastIndexOf(title);
    // Whose it is, by the pack's id: the first part of a feature's ref, and of a group's
    const toldApart = (pages: SettingsPageEntry[]) =>
      pages.map((page) => (isTaken(page.title) ? { ...page, detail: page.id.split('/')[1] } : page));
    return [
      { title: 'App', pages: ownPages },
      { title: 'Features', pages: toldApart(featurePages) },
      { title: 'Packs', pages: [installedPacks, ...toldApart(packPages)] },
    ].filter(({ pages }) => pages.length > 0);
  });
  return { groups, pages: computed(() => groups.value.flatMap(({ pages }) => pages)) };
}
