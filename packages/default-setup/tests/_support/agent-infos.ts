// The agents there are, as a window hears of them, with the models that one has, and an agent that no pack has
import type { AgentMode, FoundModels } from '#features/agents/be/provider.ts';
import { claudeModes, claudeSettings } from '#features/agents/be/providers/claude-code/settings.ts';
import { codexModes, codexSettings } from '#features/agents/be/providers/codex/settings.ts';
import type { AgentInfo, Chosen, ModeInfo } from '#features/agents/be/views.ts';

const shown = (modes: readonly AgentMode[], atOnce: boolean): ModeInfo[] =>
  modes.map(({ settings: _settings, plans, ...mode }) => ({ ...mode, ...(plans && { plans: true as const }), atOnce }));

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

/** What it says of its models: one can do all that a model can, and the other has no fast mode and thinks less at most */
export const CLAUDE_MODELS: FoundModels = {
  own: 'default',
  models: [
    {
      id: 'default',
      label: 'Default (recommended)',
      standsFor: 'Fake 5',
      description: 'Use the default model (currently Fake 5)',
      runs: 'fake-claude',
      efforts: ['low', 'medium', 'high', 'xhigh', 'max'],
      effort: 'medium',
      fast: 'Answers faster, and costs more',
    },
    {
      id: 'fake',
      label: 'Fake 5',
      description: 'Best for everyday tasks',
      runs: 'fake-claude',
      efforts: ['low', 'medium', 'high', 'xhigh', 'max'],
      effort: 'medium',
      fast: 'Answers faster, and costs more',
    },
    {
      id: 'mini',
      label: 'Mini 5',
      description: 'Fastest for quick answers',
      runs: 'fake-claude-mini',
      efforts: ['low', 'medium', 'high'],
    },
  ],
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

/** What a thread with Claude Code is set to where nobody chose a thing for it, before its models are known */
export const NOTHING_CHOSEN: Chosen = {
  agent: CLAUDE_CODE.id,
  mode: 'edits',
  isModeHeld: false,
  isInTurn: false,
  isEffortChosen: false,
  fast: false,
  settings: {},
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
      voice: { type: 'string', title: 'Voice' },
    },
  },
  atOnce: [],
  modes: [],
  commands: [],
  install: 'install-third',
  signIn: 'third login',
};
