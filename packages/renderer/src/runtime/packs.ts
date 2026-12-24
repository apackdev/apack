// This window's registered pack frontends, apart from the port that binds them, so the pack loader and the shell
// can reach them without importing the API client
import { createFePackRegistry } from '@apackdev/host/fe';

/**
 * This window's registered frontends: the app's own, which main.ts registers, and each pack's, which the shell loads.
 * The SDK's frontend lookups (steps, designations, text editor extensions) read it once bound.
 */
export const fePacks = createFePackRegistry();
