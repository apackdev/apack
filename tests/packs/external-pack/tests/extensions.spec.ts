// What a pack other than the shipped one gets registered of the kinds it adds: this is the one fixture with a step, a
// trigger, an artifact and a block. What works for `default-setup` alone, whose names and fields the code around it may
// have come to expect, fails here.
import { describe, expect, it } from 'vitest';
import { stepRegistry } from '@apackdev/sdk/steps';
import { artifactRegistry } from '@apackdev/sdk/artifacts';
import { blockRegistry } from '@apackdev/sdk/blocks';
import { validate as validatePulse } from '../src/extensions/steps/pulse/trigger.ts';

describe("a pack's declared steps", () => {
  it('reach the backend registration with the facets the backend reads', () => {
    expect(stepRegistry.getBuild('stamp')).toBeDefined();
    expect(stepRegistry.getRuntime('stamp')?.handler).toBeTypeOf('function');
    expect(stepRegistry.getTrigger('pulse')?.trackField).toBe('pulse');
    expect(stepRegistry.isTrigger('pulse')).toBe(true);

    // The frontend facet is the renderer's and is registered there, not here
  });

  it('start a new node with the label and fields their node facet declares', () => {
    expect(stepRegistry.createNodeDefaults('stamp')).toEqual({ nodeType: 'stamp', label: 'Stamp', note: 'stamped' });
    expect(stepRegistry.createNodeDefaults('pulse')).toEqual({ nodeType: 'pulse', label: 'Pulse', interval: '5m' });
  });

  /**
   * The invariant worth holding for any trigger: adding one to a flow creates a node from its defaults and
   * nothing else, and the trigger's own `validate` then runs on what was written. A required field left out
   * of the defaults is a trigger nobody can add — which is exactly what the shipped pack's `schedule` became
   * when its defaults stopped reaching the backend.
   */
  it("gives a trigger defaults that satisfy the trigger's own validator", () => {
    const fresh = stepRegistry.createNodeDefaults('pulse');

    expect(validatePulse(fresh)).toEqual({ valid: true, errors: [] });
  });
});

describe("a pack's declared artifacts and blocks", () => {
  it('are registered by type', () => {
    expect(artifactRegistry.has('stamp')).toBe(true);
    expect(blockRegistry.has('stamp')).toBe(true);
  });
});
