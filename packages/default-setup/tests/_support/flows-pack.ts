// Flows and Scripts as the app runs them, for the specs of what they do.
import { definePack } from '@apackdev/sdk/define';
import { describePack, registrationOf } from '@apackdev/sdk/framework';
import { startTestRuntime } from '@apackdev/sdk/testing';
import { registerPack } from '@apackdev/testing/harness';
import type { Outcome } from '@apackdev/state';
import { flows } from '#features/flows/next/feature.ts';
import { packId } from '#features/scripts/doors.ts';
import { scripts } from '#features/scripts/feature.ts';

const pack = definePack({ id: packId, name: 'Flows', features: { flows, scripts } });
const { ears, ...registration } = registrationOf(pack, describePack(pack, { version: '1.0.0' }));
startTestRuntime({ entityTypes: Object.values(ears!.entities), rowRules: ears!.rowRules, rowDefaults: ears!.defaults });
registerPack(registration);

/** What was answered. A refusal fails the test, saying why */
export async function answerOf<T>(asked: Promise<Outcome<T, { kind: string; message: string }>>): Promise<T> {
  const outcome = await asked;
  if (!outcome.ok) throw new Error(`Refused as ${outcome.failure.kind}: ${outcome.failure.message}`);
  return outcome.value;
}
