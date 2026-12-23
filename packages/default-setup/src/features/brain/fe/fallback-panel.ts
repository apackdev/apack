import type { BrainContext } from './contract.ts';

const isShown = (brain: { readonly data: unknown }) => (brain.data as BrainContext).inspectEnabled;

export default isShown;
