// The prompts the app ships and the user may change, by their names.
import { services } from '#generated/services.ts';

export type ShippedPrompt =
  | 'Commit Message'
  | 'DB Query System'
  | 'DB Transaction System'
  | 'Edit Phase Tips System'
  | 'Plan Phase Tips System'
  | 'Recap System';

/** A prompt as it is now, or nothing where the user deleted it */
export const findPrompt = (name: ShippedPrompt, params: Record<string, unknown> = {}): string | undefined =>
  services.prompt.usePrompt(name, params) || undefined;

/** A prompt that what is asked can't do without */
export function promptNamed(name: ShippedPrompt, params: Record<string, unknown> = {}): string {
  const prompt = findPrompt(name, params);
  if (prompt === undefined) throw new Error(`There is no prompt "${name}" any more. Restore it under Prompts`);
  return prompt;
}
