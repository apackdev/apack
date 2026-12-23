// An action's code and a prompt's template as the code surface edits them in a tab: read from the row, and saved into it.
import type { ActionEntity, PromptEntity } from '@apackdev/sdk';
import type { CommandScope } from '@apackdev/sdk/framework';
import type { IdOf } from '@apackdev/sdk/define';
import { actionQueries, actionCommands } from '#features/actions/be/repository/index.ts';
import { promptQueries, promptCommands } from '#features/prompts/be/repository/index.ts';

type ScriptScope = CommandScope<'not-found'>;

export function openAction({ actionId }: { actionId: string }, { refuse }: ScriptScope): ActionEntity {
  const action = actionQueries.byId(actionId as IdOf);
  if (!action) throw refuse('not-found', `Action ${actionId} not found`);
  return action;
}

/** Saves the code into the action, and answers the action as it is then */
export function saveAction({ actionId, actionFn }: { actionId: string; actionFn: string }, scope: ScriptScope): ActionEntity {
  actionCommands.update(openAction({ actionId }, scope).id, { actionFn });
  return openAction({ actionId }, scope);
}

export function openPrompt({ promptId }: { promptId: string }, { refuse }: ScriptScope): PromptEntity {
  const prompt = promptQueries.byId(promptId as IdOf);
  if (!prompt) throw refuse('not-found', `Prompt ${promptId} not found`);
  return prompt;
}

/** Saves the template into the prompt, and answers the prompt as it is then */
export function savePrompt({ promptId, templateFn }: { promptId: string; templateFn: string }, scope: ScriptScope): PromptEntity {
  promptCommands.update(openPrompt({ promptId }, scope).id, { templateFn });
  return openPrompt({ promptId }, scope);
}
