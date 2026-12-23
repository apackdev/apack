import type { Value } from '@apackdev/state';
import type { SurfaceChrome } from '@apackdev/sdk/fe';
import type { CodeShape } from './state.ts';

const codeChrome: SurfaceChrome<Value<CodeShape>> = {
  default: { label: 'Code', target: 'canvas' },
  states: {
    canvas: {
      breadcrumb: { label: 'Code', target: 'canvas' },
    },
  },
};

export default codeChrome;
