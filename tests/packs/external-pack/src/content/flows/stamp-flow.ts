import type { FlowDSL } from '@apackdev/sdk/build';
import { pulse, stamp } from '#generated/flow-helpers.ts';

/** A flow made of nothing but what this pack declares: its trigger and its step */
export default {
  'Stamp Flow': [pulse('5m', [[stamp('stamped by the shipped flow')]])],
} satisfies FlowDSL;
