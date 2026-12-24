// The actions and prompts that this pack ships, which a user may change (Scripts).
import type { ScriptDefinition } from '@apackdev/sdk/define';
import { commitMessage, editAdvice, planAdvice, recap } from './prompts.ts';
import type { PackServices } from './services.ts';

// Here and not beside the services: the editor's declarations are made of that module, with no package in them to add to
declare module '@apackdev/sdk/define' {
  interface ScriptServices extends PackServices {}
}

export const scripts: ScriptDefinition[] = [commitMessage, recap, planAdvice, editAdvice];
