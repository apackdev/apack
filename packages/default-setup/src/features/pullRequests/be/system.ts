// Hears that the app's secrets changed, which a sign-in that could not be read is tried again after. Everything else of
// the pull requests is asked for as a command (`commands.ts`).
import { state } from '#generated/state.ts';
import type { IncomingOnlyEventsOf } from '@apackdev/sdk/events';
import type { Contract } from './contract.ts';
import { secretsChanged } from './sign-in.ts';
import type { SystemOf } from '@apackdev/sdk/define';

export const pullRequestsSystem: SystemOf<Contract> = state<{}, IncomingOnlyEventsOf<Contract>>()({
  on: { SECRETS_CHANGED: () => secretsChanged() },
});
