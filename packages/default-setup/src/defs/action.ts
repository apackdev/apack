/**
 * Action DSL type surface for Monaco intellisense.
 * Defines what's available as globals in the action code editor, but for `params`, which the editor declares itself
 * from the action's own input.
 */

import type { Services } from '#generated/services.ts';

// What actions receive as `services`: the pack's generated type, host services included (as content actions import it)
export const services = undefined as unknown as Services;
export type { Services };

export type { ActionEntity } from '@apackdev/sdk';

export { z, type z as Z } from 'zod';
