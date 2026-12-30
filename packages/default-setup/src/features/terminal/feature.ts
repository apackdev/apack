import { defineFeature } from '@apackdev/sdk/define';
import { attentionOf } from './be/attention.ts';
import { terminalSystem } from './be/system.ts';
import { commandsUnderWay } from './be/under-way.ts';
import { Terminal } from './entities.ts';
import { flowEvents } from './flow-events.ts';
import { settings } from './settings.ts';

export const terminal = defineFeature({
  description: 'Runs the terminals in Code and restores them when apack starts again.',
  entities: { Terminal },
  settings,
  settingsIcon: 'Terminal',
  settingsLayout: [
    { fields: ['restore', 'confirmClose', 'closeOnTabClose', 'max', 'shellIntegration'] },
    { title: 'Cursor', fields: ['cursorStyle', 'cursorInactiveStyle', 'cursorBlink'] },
    { title: 'Links, clipboard and bell', fields: ['linkPreview', 'copyOnSelect', 'clipboardWrite', 'bell'] },
    { title: 'Scripts and targets', fields: ['scripts', 'targets'] },
  ],
  system: terminalSystem,
  flowEvents,
  // Only once all of them are back: a program that waited before the backend started again waits still
  attention: ({ at, data }) => (at === 'ready' ? attentionOf(data.terminals) : undefined),
  underWay: ({ data }) => commandsUnderWay(data.terminals),
});
