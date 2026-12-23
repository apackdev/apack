import { computed, type Ref } from 'vue';
import { GitCommitHorizontal, Archive, GitFork } from 'lucide-vue-next';
import type { MenuAction } from '@apackdev/ui/design/Menu';
import { useSettings } from '#generated/settings-fe.ts';
import type { CodeSettings } from '#generated/types.ts';

type SectionKey = 'showCommits' | 'showStashes' | 'showWorktrees';

/** The menu of a section of the side panel: which of its sections are shown */
export function useSectionVisibilityMenu(codeSettings: Ref<CodeSettings | undefined>) {
  const preferences = useSettings('code');

  const isVisible = (key: SectionKey) => (key === 'showCommits' ? codeSettings.value?.showCommits !== false : !!codeSettings.value?.[key]);

  const toggle = (key: SectionKey) => {
    const value = !isVisible(key);
    const update =
      key === 'showCommits'
        ? { path: ['showCommits'] as const, value }
        : key === 'showStashes'
          ? { path: ['showStashes'] as const, value }
          : { path: ['showWorktrees'] as const, value };
    void preferences.set(update);
  };

  return computed<MenuAction[]>(() =>
    [
      { label: 'Commits', icon: GitCommitHorizontal, key: 'showCommits' as SectionKey },
      { label: 'Stashes', icon: Archive, key: 'showStashes' as SectionKey },
      { label: 'Worktrees', icon: GitFork, key: 'showWorktrees' as SectionKey },
    ].map(({ label, icon, key }) => ({ label, icon, checked: isVisible(key), staysOpen: true, run: () => toggle(key) })),
  );
}
