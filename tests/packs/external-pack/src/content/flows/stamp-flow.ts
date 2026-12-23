import type { FlowDSL } from '@apackdev/sdk/build';

/** A flow made of nothing but what this pack declares: its trigger and its step */
export default {
  'Stamp Flow': [{ pulse: '5m', label: 'Pulse (5m)', exits: [[{ type: 'stamp', note: 'stamped by the shipped flow' }]] }],
} satisfies FlowDSL;
