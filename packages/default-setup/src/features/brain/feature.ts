// What the chat still runs on: the flows and actions of `src/content` hear of a message and answer it. The agents feature
// takes the chat over and deletes this folder in the same commit, with `src/content/{actions,flows,prompts}` and `src/replaced`.
import { defineFeature } from '@apackdev/sdk/define';
import { action, prompt } from './be/run.ts';
import { brainSystem } from './be/system.ts';

export const brain = defineFeature({
  description: 'Answers what is said in a thread',
  designation: 'brain',
  system: brainSystem,
  services: { action, prompt },
});
