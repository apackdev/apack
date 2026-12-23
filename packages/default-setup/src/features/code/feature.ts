import { defineFeature } from '@apackdev/sdk/define';
import { cliService } from './be/services/cli.ts';
import { codexService } from './be/services/codex/index.ts';
import { githubService } from './be/services/github.ts';
import { codeSystem } from './be/system.ts';
import { settings } from './settings.ts';

export const code = defineFeature({
  description: 'Work with project files, terminals and coding agents.',
  settings,
  settingsForm: './fe/settings.vue',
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
  services: { cli: cliService, codex: codexService, github: githubService },
});
