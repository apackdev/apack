// What the Code surface draws is all under `fe/`, the screens of source control, pull requests and terminals too: their
// systems, commands, settings and entities are in the features of those names.
import { defineFeature } from '@apackdev/sdk/define';
import { codeCommands } from './be/commands.ts';
import { findOpenable } from './be/find.ts';
import { noteOpened } from './be/recent-files.ts';
import { cliService } from './be/services/cli.ts';
import { codexService } from './be/services/codex/index.ts';
import { codeSystem } from './be/system.ts';
import { RecentFile } from './entities.ts';
import { settings } from './settings.ts';

export const code = defineFeature({
  description: 'Work with project files, terminals and coding agents.',
  entities: { RecentFile },
  settings,
  settingsLayout: [
    { title: 'Editor', fields: ['defaultBaseDirectory', 'enablePreview', 'mdEditorDefault'] },
    { title: 'GitHub', component: './fe/features/github/GitHubAccount.vue' },
    {
      title: 'Git',
      fields: ['autoFetchRemote', 'autoFetchIntervalSeconds', 'logGitCommands', 'trustedRepositories'],
    },
    {
      title: 'Commit panel',
      fields: ['showCommits', 'showStashes', 'showWorktrees', 'trailersRemovedOnCommit'],
    },
    {
      title: 'Terminals',
      fields: ['restoreTerminals', 'confirmTerminalClose', 'closeTerminalOnTabClose', 'maxTerminals', 'enableShellIntegration'],
    },
    {
      title: 'Cursor, links and clipboard',
      fields: ['cursorStyle', 'cursorInactiveStyle', 'cursorBlink', 'linkPreview', 'copyOnSelect', 'terminalClipboardWrite'],
    },
    {
      title: 'Bell',
      fields: ['bellFlash', 'bellNotification'],
    },
    { title: 'Scripts and targets', fields: ['terminalScripts', 'terminalTargets'] },
  ],
  commands: { ...codeCommands, fileOpened: noteOpened },
  search: findOpenable,
  system: codeSystem,
  surface: {
    label: 'Code',
    icon: 'Code2',
    defaultVisible: true,
    isPinned: false,
    state: './fe/state.ts',
    canvas: './fe/canvas/canvas.vue',
    panel: './fe/features/panel.vue',
    chrome: './fe/chrome.ts',
    palette: [
      { id: 'go-to-file', title: 'Go to a file', shortcut: 'cmd+p', event: { type: 'GO_TO_FILE' } },
      { id: 'search-files', title: 'Search in files', shortcut: 'cmd+shift+f', event: { type: 'FOCUS_SEARCH' } },
      { id: 'save', title: 'Save', shortcut: 'cmd+s', when: 'tabs.active', event: { type: 'SAVE_ACTIVE_FILE' } },
      // Without a tab its keys are left to the window: a popout closes by them
      {
        id: 'close-tab',
        title: 'Close tab',
        shortcut: 'cmd+w',
        when: 'tabs.active',
        repeats: true,
        event: { type: 'CLOSE_ACTIVE_TAB' },
      },
      { id: 'reopen-tab', title: 'Reopen closed tab', when: 'tabs.closed', repeats: true, event: { type: 'REOPEN_TAB' } },
      { id: 'terminal', title: 'Show or hide the terminal', shortcut: 'ctrl+`', event: { type: 'OPEN_TERMINAL' } },
      { id: 'new-terminal', title: 'New terminal in a tab', shortcut: 'ctrl+shift+`', event: { type: 'OPEN_TERMINAL_TAB' } },
      { id: 'previous-panel', title: 'Previous panel', shortcut: 'cmd+shift+[', repeats: true, event: { type: 'NAVIGATE_PREV_PANEL' } },
      { id: 'next-panel', title: 'Next panel', shortcut: 'cmd+shift+]', repeats: true, event: { type: 'NAVIGATE_NEXT_PANEL' } },
    ],
  },
  designation: 'code',
  services: { cli: cliService, codex: codexService },
});
