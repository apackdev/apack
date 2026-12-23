import type { ExecutionContext, StepInput } from '@apackdev/sdk/steps';
import { memoStamp } from '../../../features/memos/be/stamp-service.ts';

export function handler(_input: StepInput, node: unknown, _ctx: ExecutionContext, actor: unknown): void {
  const { note } = node as { note?: string };
  memoStamp.write(note ?? 'stamped');
  (actor as { send: (event: unknown) => void }).send({ type: 'COMPLETE', result: { note } });
}
