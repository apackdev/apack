// The agents there are, as a window hears of them, and one that no pack has
import type { AgentMode } from '#features/agents/be/provider.ts';
import { claudeModes, claudeSettings } from '#features/agents/be/providers/claude-code/settings.ts';
import { codexModes, codexSettings } from '#features/agents/be/providers/codex/settings.ts';
import type { AgentInfo, ModeInfo } from '#features/agents/be/views.ts';

const shown = (modes: readonly AgentMode[], atOnce: boolean): ModeInfo[] =>
  modes.map(({ settings: _settings, ...mode }) => ({ ...mode, atOnce }));

export const CLAUDE_CODE: AgentInfo = {
  id: 'claude-code',
  name: 'Claude Code',
  settings: claudeSettings,
  atOnce: ['permissionMode'],
  modes: shown(claudeModes, true),
  commands: [],
  install: 'install-claude',
  signIn: 'claude login',
};

export const CODEX: AgentInfo = {
  id: 'codex',
  name: 'Codex',
  settings: codexSettings,
  atOnce: ['approvals'],
  modes: shown(codexModes, false),
  commands: [],
  install: 'install-codex',
  signIn: 'codex login',
};

/** One this pack knows nothing of, but that it is there */
export const THIRD: AgentInfo = {
  id: 'third',
  name: 'Third',
  settings: {
    type: 'object',
    properties: {
      pace: {
        type: 'string',
        title: 'Pace',
        enum: ['slow', 'fast'],
        default: 'slow',
        'x-labels': { slow: 'Slowly', fast: 'Quickly' },
        'x-control': 'segmented',
      },
    },
  },
  atOnce: [],
  modes: [],
  commands: [],
  install: 'install-third',
  signIn: 'third login',
};
