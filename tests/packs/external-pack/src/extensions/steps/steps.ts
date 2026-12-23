import { pulseStep } from './pulse/step.ts';
import { stampStep } from './stamp/step.ts';

/** The kinds of step this pack adds to flows */
export const steps = { stamp: stampStep, pulse: pulseStep };
