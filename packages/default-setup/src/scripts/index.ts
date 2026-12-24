// The actions and prompts that this pack ships, which a user may change (Scripts).
import type { ScriptDefinition } from '@apackdev/sdk/define';
import { commitMessage, editAdvice, planAdvice, recap } from './prompts.ts';

export const scripts: ScriptDefinition[] = [commitMessage, recap, planAdvice, editAdvice];
