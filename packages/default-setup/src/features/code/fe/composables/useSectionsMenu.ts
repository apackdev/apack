import { computed, type Component, type ComputedRef } from 'vue';
import { Archive, GitCommitHorizontal, GitFork } from 'lucide-vue-next';
import type { MenuItem } from '@apackdev/ui/design/Menu';
import { useState } from '#generated/fe.ts';
import type { Section } from '../features/commit/state.ts';

const SECTIONS: { section: Section; label: string; icon: Component }[] = [
  { section: 'commits', label: 'Commits', icon: GitCommitHorizontal },
  { section: 'stashes', label: 'Stashes', icon: Archive },
  { section: 'worktrees', label: 'Worktrees', icon: GitFork },
];

/** The menu that says which parts of source control are shown under the changes */
export function useSectionsMenu(): ComputedRef<MenuItem[]> {
  const { child } = useState('code');
  const { state: commit, send } = useState(() => child('commit'));
  return computed(() =>
    SECTIONS.map(({ section, label, icon }) => ({
      label,
      icon,
      checked: commit.value?.data.sections.includes(section) === true,
      staysOpen: true,
      run: () => send({ type: 'commit.TOGGLE_SECTION', section }),
    })),
  );
}
