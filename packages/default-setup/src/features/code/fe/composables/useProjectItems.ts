import { computed } from 'vue';
import { Layers, ListPlus, Settings2, SquarePlus } from 'lucide-vue-next';
import type { AppProject } from '@apackdev/sdk';
import { notify, openSettings } from '@apackdev/sdk/fe';
import { DEFAULT_COLORS } from '@apackdev/ui/design/ColorPicker';
import { dotOf } from '@apackdev/ui/design/dot-of';
import type { MenuItem } from '@apackdev/ui/design/Menu';
import { useAppSettings } from '#generated/fe.ts';
import { lastNameOf } from '../utils/file-paths.ts';

const nameOf = ({ name }: AppProject) => name || 'Unnamed project';
/** The last two names of a path, which tell one checkout from another */
const shortOf = (path: string) => path.split(/[\\/]/).filter(Boolean).slice(-2).join('/') || path;

/** What the menus of folders have about the user's projects */
export function useProjectItems() {
  const { value: settings, set } = useAppSettings();
  const projects = computed(() => settings.value?.projects ?? []);

  async function keep(value: AppProject[]) {
    const result = await set({ path: ['projects'], value });
    if (result.status === 'refused') notify({ kind: 'error', title: "Couldn't save the projects", text: result.problems.join('; ') });
  }

  /** The folders of the projects, for one of them to be opened */
  function foldersToOpen(open: (folder: string) => void): MenuItem[] {
    if (projects.value.length === 0) return [];
    const items = projects.value.flatMap((project): MenuItem[] => [
      { heading: nameOf(project) },
      ...project.directories.map((folder) => ({ label: shortOf(folder), icon: dotOf(project.color), run: () => open(folder) })),
    ]);
    return [{ label: 'Open project', icon: Layers, items }];
  }

  /** For a folder to be a project, or a part of one */
  function itemsFor(folder: string): MenuItem[] {
    const { value: all } = projects;
    const color = DEFAULT_COLORS[all.length % DEFAULT_COLORS.length];
    const toJoin = all.map((project, index) => {
      const { color: own, directories } = project;
      const isIn = directories.includes(folder);
      const join = () => keep(all.with(index, { ...project, directories: [...directories, folder] }));
      return { label: nameOf(project), icon: dotOf(own), checked: isIn, disabled: isIn, run: join };
    });
    return [
      {
        label: 'New project from folder',
        icon: SquarePlus,
        run: () => keep([...all, { name: lastNameOf(folder), directories: [folder], color }]),
      },
      ...(toJoin.length > 0 ? [{ label: 'Add to project', icon: ListPlus, items: toJoin }] : []),
      { label: 'Manage projects…', icon: Settings2, run: () => openSettings('projects') },
    ];
  }

  return { foldersToOpen, itemsFor };
}
