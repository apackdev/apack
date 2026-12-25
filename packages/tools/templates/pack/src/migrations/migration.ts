import type { Migration } from '@apackdev/sdk/define';

export const __NAME__: Migration = {
  description: 'Describe what this migration changes',
  // Runs again on every start in development, so it changes only what still needs it
  up() {},
};
