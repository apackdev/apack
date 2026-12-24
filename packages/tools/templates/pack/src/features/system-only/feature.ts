import { defineFeature } from '@apackdev/sdk/define';
import { __FEATURE__System } from './be/system.ts';

export const __FEATURE__ = defineFeature({
  description: __DESCRIPTION__,
  system: __FEATURE__System,
});
