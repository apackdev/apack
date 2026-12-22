/**
 * Prompt DSL type surface for Monaco intellisense.
 * Defines what's available as globals in the prompt code editor, but for `params`, which the editor declares itself
 * from the prompt's own inputs.
 * Stubs throw at runtime — they exist only for their type signatures.
 */

export type { PromptEntity } from '@apackdev/sdk';

export function usePrompt(_label: string, _params: Record<string, unknown>): string | undefined {
  throw new Error('usePrompt is only available within prompt template execution context');
}
