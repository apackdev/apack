// Hears that the app's secrets changed, which a sign-in that could not be read is tried again after. Everything else of
// the pull requests is asked for as a command (`commands.ts`).
import { state } from '#generated/state.ts';
import type { IncomingOnlyEventsOf } from '@apackdev/sdk/framework';
import type { Contract } from './contract.ts';
import { secretsChanged } from './sign-in.ts';

export default state<{ data: {} }, IncomingOnlyEventsOf<Contract>>()({
  data: {},
  on: { SECRETS_CHANGED: () => secretsChanged() },
});
