// Reading the backend's bound runtime and unbinding either is the host's: @apackdev/sdk/runtime, which packs import (and the
// app bridges to them), doesn't export that; @apackdev/sdk/runtime/internals, a source-only entry, does. Reading the window's
// is the SDK's own
import { describe, expect, it } from 'vitest';
import * as runtime from '../../src/runtime/index.ts';
import * as internals from '../../src/runtime/internals.ts';

const HOST_ONLY = ['unbindHost', 'boundHost', 'unbindFeHost'];

describe('@apackdev/sdk/runtime/internals', () => {
  it('holds what @apackdev/sdk/runtime leaves out', () => {
    expect(Object.keys(runtime).filter((name) => [...HOST_ONLY, 'boundFeHost'].includes(name))).toEqual([]);
    expect(Object.keys(internals)).toEqual(expect.arrayContaining(HOST_ONLY));
  });
});
