// What the components of the page share: where it is, the pages as they are now, and what a person can do to them. What
// was refused says why in a notice.
import { computed, inject, provide, ref, shallowRef, watch, type InjectionKey } from 'vue';
import { confirm, focusUnlessCovered, notify, surfaceStorage, usePlace } from '@apackdev/sdk/fe';
import type { TransferResult } from '@apackdev/ui/components/TransferEnd';
import { formatCount } from '@apackdev/ui/format';
import { useFeature } from '#generated/fe.ts';
import { ref as refOf } from '#generated/ref.ts';
import type { NewPage, PageChanges } from '../commands.ts';
import type { PageId } from '../entities.ts';
import { titleOf, treeOf, type PagePlace } from '../tree.ts';
import { fileActions } from './files.ts';
import { useFolders } from './folders.ts';
import { nodeIdOf, openFolders, parentOf } from './nodes.ts';
import { told } from './told.ts';
import { EXPORT_HELP, exportInto, IMPORT_HELP, importFrom } from './transfers.ts';

/** Where the page can be. At home it shows what was open last */
export type Places = {
  /** A page, beside its list when it is a task in one, unless it is open by itself */
  Document: { id: PageId; alone?: true };
  /** A file in a folder on disk, by the page of that folder. One that got another name while it is open goes on as it was */
  file: { id: PageId; file: string; openedAs?: string };
  trash: {};
};

/** What is done with a folder once a person has chosen one, and how that is asked */
export interface FolderQuestion {
  title: string;
  text: string;
  action: string;
  /** Answers how it ended, which is shown before the question goes, or nothing where the page itself shows it */
  run(directory: string): Promise<TransferResult | undefined>;
}

function createPages() {
  const { view, run, settings } = useFeature('pages');
  const place = usePlace<Places>();
  const stored = surfaceStorage(refOf('pages'));

  const read = view.tree();
  const all = computed(() => read.data ?? []);
  const tree = computed(() => treeOf(all.value));
  const tags = view.tags();
  const inTrash = view.trash();
  /** What takes away the notice that a page is in the trash, by the page. It offers to undo that, so it goes when the page is out */
  const trashNotices = new Map<PageId, () => void>();
  watch(
    () => inTrash.data ?? [],
    (now, before) => {
      const still = new Set(now.map(({ id }) => id));
      for (const { id } of before) {
        if (still.has(id)) continue;
        trashNotices.get(id)?.();
        trashNotices.delete(id);
      }
    },
  );

  /** The rows that are open in the tree, by their names */
  const expanded = ref<string[]>(JSON.parse(stored.get('expanded') ?? '[]') as string[]);
  watch(expanded, (names) => {
    stored.set('expanded', JSON.stringify(names.filter((name) => tree.value.page(name.split('/')[0]))));
  });

  /** The row of what is open, by its name, below those it is under */
  const shownRow = computed((): string[] => {
    const file = place.at('file');
    const id = file?.id ?? place.at('Document')?.id;
    if (!id || !tree.value.page(id)) return [];
    const names: string[] = [...tree.value.above(id).map((page) => page.id), id];
    if (!file) return names;
    const within: string[] = [];
    for (let part = file.file; part; part = parentOf(part)) within.unshift(nodeIdOf({ id, file: part }));
    return [...names, ...within];
  });
  /** What is open beside the tree is read too, whether or not the tree shows it */
  const folders = useFolders(
    () => openFolders(tree.value, new Set([...expanded.value, ...(place.at('file') ? shownRow.value.slice(0, -1) : shownRow.value)])),
    () => tree.value,
    run.listFiles,
  );

  /** What was just made, a page or a file, whose name is typed next */
  const fresh = shallowRef<string>();
  /** The page or the file that is open, by its name. A file goes by the one it was opened with */
  const opened = computed(() => {
    const file = place.at('file');
    return place.at('Document')?.id ?? (file && (file.openedAs ?? nodeIdOf(file)));
  });
  /** What was just gone to, and what had the keys then. What the window starts with isn't gone to */
  let entered: { name: string; from: Element | null } | undefined;
  watch(opened, (name) => {
    entered = name === undefined ? undefined : { name, from: document.activeElement };
  });
  /** The row of the tree whose name is being typed */
  const renaming = ref<string | null>(null);
  /** The folder that is being asked for */
  const question = shallowRef<FolderQuestion>();

  const open = (id: PageId, options: { alone?: true } = {}) => place.go('Document', { id, ...options });
  const expand = (name: string) => {
    if (!expanded.value.includes(name)) expanded.value = [...expanded.value, name];
  };

  /** `“Plans”`, or how many there are */
  const named = (ids: readonly PageId[]) => {
    const only = ids.length === 1 && tree.value.page(ids[0]);
    return only ? `“${titleOf(only)}”` : formatCount(ids.length, 'page');
  };

  return {
    view,
    run,
    settings,
    place,
    stored,
    all,
    tree,
    /** What the pages are read with. It has nothing until they are there, and says why they could not be read */
    read,
    /** Those that were open last, the latest first */
    recent: view.recent({ limit: 20 }),
    inTrash,
    /** The tags pages have, with how many have each */
    tagsInUse: computed(() => tags.data ?? []),
    /** The page that is open. While another is read it is still the one before */
    shown: view.byId(
      () => {
        const open = place.at('Document');
        return open && { id: open.id };
      },
      { keepPrevious: true },
    ),
    shownRow,
    expanded,
    folders,
    opened,
    renaming,
    question,
    open,
    expand,

    /**
     * Gives the keys to a page or a file that can be typed in now: to its name when it was just made, to its text when it was
     * just gone to. They stay where they are when the person began to type somewhere else while it was read.
     */
    giveKeys(name: string, to: { name(): void; text(): void }) {
      if (entered?.name !== name) return;
      const { from } = entered;
      const isNew = fresh.value === name;
      entered = fresh.value = undefined;
      // What was asked of the page before it was drawn is done first, as finding words in it, whose field takes the keys
      requestAnimationFrame(() => {
        const { activeElement } = document;
        if (activeElement !== from && activeElement?.matches('input, textarea, [contenteditable="true"]')) return;
        focusUnlessCovered(() => (isNew ? to.name() : to.text()));
      });
    },

    files: fileActions({ run, place, fresh, renaming, expand: (folder) => expand(nodeIdOf(folder)) }),

    async add(page: NewPage, at: Partial<PagePlace> = {}) {
      const added = await told(run.add({ page, ...at }));
      if (!added.ok) return;
      fresh.value = added.value;
      open(added.value);
    },

    /** Makes pages of files that were dropped here, and opens the first */
    async addFiles(files: readonly File[], at: Partial<PagePlace> = {}) {
      const readable = files.filter(({ name }) => /\.(?:md|markdown|txt|text)$/i.test(name));
      if (readable.length < files.length) {
        notify({
          kind: 'warning',
          title: 'Only Markdown and text files can become pages',
          text: `Skipped ${formatCount(files.length - readable.length, 'file')}.`,
        });
      }
      if (readable.length === 0) return;
      const read = await Promise.all(readable.map(async (file) => ({ name: file.name, text: await file.text() })));
      const added = await told(run.addPages({ files: read, ...at }));
      if (added.ok) open(added.value[0]);
    },

    change: (id: PageId, changes: PageChanges) => told(run.change({ id, changes })),

    async changeAll(ids: readonly PageId[], changes: PageChanges) {
      await Promise.all(ids.map((id) => told(run.change({ id, changes }))));
    },

    move: (ids: PageId[], at: PagePlace) => told(run.move({ ids, ...at })),

    async trash(ids: PageId[]) {
      const title = `Moved ${named(ids)} to the trash`;
      const isFolder = ids.some((id) => tree.value.page(id)?.path !== undefined);
      const trashed = await told(run.trash({ ids }));
      if (!trashed.ok) return;
      const takeAway = notify({
        kind: 'info',
        title,
        ...(isFolder && { text: 'The folder and its files stay on your disk.' }),
        action: { label: 'Undo', run: () => void told(run.restore({ ids })) },
      });
      for (const id of ids) trashNotices.set(id, takeAway);
    },

    restore: (ids: PageId[]) => told(run.restore({ ids })),

    /** Deletes a page of the trash for good, once the person is sure */
    async destroy(page: { id: PageId; title: string }) {
      const under = inTrash.data?.find(({ id }) => id === page.id)?.under ?? 0;
      const isSure = await confirm({
        title: `Permanently delete “${titleOf(page)}”?`,
        text: under > 0 ? `This also deletes ${formatCount(under, 'subpage')} and can't be undone.` : "This can't be undone.",
        action: 'Delete',
        danger: true,
      });
      if (isSure) await told(run.destroy({ ids: [page.id] }));
    },

    /** Makes a page what its pack ships again, once the person is sure */
    async resetShipped(page: { id: PageId; title: string }) {
      const isSure = await confirm({
        title: `Reset “${titleOf(page)}”?`,
        text: "Your changes are replaced with the version from its pack. This can't be undone.",
        action: 'Reset',
        danger: true,
      });
      if (isSure) await told(run.resetShipped({ id: page.id }));
    },

    async emptyTrash() {
      const count = (inTrash.data ?? []).reduce((all, { under }) => all + 1 + under, 0);
      const isSure = await confirm({
        title: `Permanently delete ${formatCount(count, 'page')}?`,
        text: "This can't be undone.",
        action: 'Empty trash',
        danger: true,
      });
      if (isSure) await told(run.emptyTrash());
    },

    exportPages(ids?: PageId[]) {
      question.value = {
        title: ids ? `Export ${named(ids)}` : 'Export all pages',
        text: EXPORT_HELP,
        action: 'Export',
        run: (into) => exportInto(run, into, ids),
      };
    },

    importPages(at: Partial<PagePlace> = {}) {
      question.value = {
        title: 'Import pages',
        text: IMPORT_HELP,
        action: 'Import',
        run: (from) => importFrom(run, from, at),
      };
    },

    linkFolder(at: Partial<PagePlace> = {}) {
      question.value = {
        title: 'Add a folder from disk',
        text: 'The folder appears among your pages. Its files stay where they are on your disk.',
        action: 'Add',
        run: async (directory) => {
          const linked = await run.linkFolder({ directory, ...at });
          if (!linked.ok) return { failed: linked.failure.message };
          open(linked.value);
        },
      };
    },

    relinkFolder(id: PageId) {
      question.value = {
        title: 'Locate the folder',
        text: 'Choose the folder again if it was moved or renamed.',
        action: 'Choose',
        run: async (directory) => {
          const relinked = await run.relinkFolder({ id, directory });
          if (!relinked.ok) return { failed: relinked.failure.message };
        },
      };
    },
  };
}

export type Pages = ReturnType<typeof createPages>;
const PAGES: InjectionKey<Pages> = Symbol('pages');

/** Makes what the components in this one share */
export function providePages(): Pages {
  const pages = createPages();
  provide(PAGES, pages);
  return pages;
}

export const usePages = (): Pages => inject(PAGES)!;
