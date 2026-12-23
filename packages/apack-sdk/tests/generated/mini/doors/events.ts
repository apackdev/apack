import { packSends } from '../../../../src/events/index.ts';
import type { PackSends } from '../../../../src/generated/index.ts';
import { packId } from './ref.ts';
import type { PackNet } from './state.ts';

export const { tell, ask, broadcast, sendToWindow, sendToSurface }: PackSends<PackNet> = packSends<PackNet>(packId);
