import { defineFeature } from '@apackdev/sdk/define';
import { cliService } from './be/services/cli.ts';
import { codexService } from './be/services/codex/index.ts';
import { githubService } from './be/services/github.ts';
import { codeSystem } from './be/system.ts';
import { settings } from './settings.ts';

export const code = defineFeature({
  description: 'Work with project files, terminals and coding agents.',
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
      title: 'Bell and notifications',
      fields: ['bellFlash', 'bellNotification', 'terminalStatusNotification'],
    },
    { title: 'Scripts and targets', fields: ['terminalScripts', 'terminalTargets'] },
    { fields: ['hotkeys'] },
  ],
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
    hotkeys: [
      { action: 'openTerminal', global: false },
      { action: 'openTerminalTab', global: false },
      { action: 'navigatePrevPanel', global: false },
      { action: 'navigateNextPanel', global: false },
      { action: 'focusSearch', global: false },
    ],
  },
  designation: 'code',
  services: { cli: cliService, codex: codexService, github: githubService },
});
