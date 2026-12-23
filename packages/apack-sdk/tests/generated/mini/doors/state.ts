import { forNet } from '@apackdev/state';
import type { NetOf } from '../../../../src/generated/index.ts';
import { resolveName } from '../../../../src/ids/index.ts';
import { packId, type PackFeatures } from './ref.ts';

interface SystemContracts {
  notes: import('../features/notes/be/contract.ts').Contract;
}
interface SurfaceContracts {
  notes: import('../features/notes/fe/contract.ts').Contract;
}
export interface PackNet extends NetOf<PackFeatures, SystemContracts, SurfaceContracts> {}

export const state: ReturnType<typeof forNet<PackNet>> = forNet<PackNet>((name) => resolveName(name, packId));
