// A prompt's template as the code surface edits it in a tab: opened from the prompt, and saved back into it
import type { PromptsAsks } from '../contract.ts';
import type { NormalizeAsks } from '@apackdev/sdk/events';
import { state } from '#generated/state.ts';
import { promptQueries, promptCommands } from '#features/prompts/be/repository/index.ts';
import type { IdOf } from '@apackdev/sdk/define';

/** The code system's child for prompts' templates. It holds nothing: its asks are answered from the prompts' repository */
export const promptsSystem = state<{}, never, NormalizeAsks<PromptsAsks>>()({
  answers: {
    'codePrompts.OPEN_PROMPT': ({ promptId }, { refuse }) => {
      const prompt = promptQueries.byId(promptId as IdOf);
      if (!prompt) throw refuse('not-found', `Prompt ${promptId} not found`);
      return { ...prompt, templateFnContent: prompt.templateFn };
    },
    'codePrompts.SAVE_PROMPT': ({ promptId, templateFn }, { refuse }) => {
      promptCommands.update(promptId as IdOf, { templateFn });
      const updated = promptQueries.byId(promptId as IdOf);
      if (!updated) throw refuse('not-found', `Prompt ${promptId} not found`);
      return updated;
    },
  },
});
