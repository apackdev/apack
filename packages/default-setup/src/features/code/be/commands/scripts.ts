// An action's code and a prompt's template, as either is edited in a tab of the code surface.
import type { CommandScope } from '@apackdev/sdk/framework';
import type { IdOf } from '@apackdev/sdk/define';
import { actionQueries, actionCommands } from '#features/actions/be/repository/index.ts';
import { promptQueries, promptCommands } from '#features/prompts/be/repository/index.ts';
import type { CodeScript } from '../types.ts';

type ScriptScope = CommandScope<'not-found'>;

interface NamedScript {
  of: 'action' | 'prompt';
  id: string;
}

export function readScript({ of, id }: NamedScript, { refuse }: ScriptScope): CodeScript {
  if (of === 'action') {
    const action = actionQueries.byId(id as IdOf);
    if (action) return { name: action.label, code: action.actionFn, params: action.input };
  } else {
    const prompt = promptQueries.byId(id as IdOf);
    if (prompt) return { name: prompt.label, code: prompt.templateFn, params: prompt.inputs };
  }
  throw refuse('not-found', `This ${of} is no longer there`);
}

export function saveScript({ code, ...script }: NamedScript & { code: string }, scope: ScriptScope): void {
  readScript(script, scope);
  if (script.of === 'action') actionCommands.update(script.id as IdOf, { actionFn: code });
  else promptCommands.update(script.id as IdOf, { templateFn: code });
}
