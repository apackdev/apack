import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { compile } from '../../src/build/compilers/flow-compiler.ts';
import { resolveTracks, type DSLStepNode } from '../../src/build/compilers/flow-types.ts';
import { SDK_ROLES } from '../../src/types/sdk-entities.ts';
import { startTestRuntime, testPacks } from '../../src/testing/index.ts';
import { createRoundTrip } from './helpers/round-trip.ts';
import { wrapInFlow } from './helpers/dsl-factories.ts';
import { steps, ctx, flows } from './helpers/fixtures.ts';
import { ALL_TEST_STEPS } from './helpers/test-steps.ts';

// The registered steps these compile against: the stand-in's, which the specs fill
startTestRuntime();

/** An exported switch step */
interface SwitchNode extends DSLStepNode {
  conditions: { if: string; steps: DSLStepNode[] }[];
  else: DSLStepNode[];
}
const asSwitch = (node: DSLStepNode) => node as SwitchNode;

const rt = createRoundTrip(SDK_ROLES.ROOT_FLOW);

beforeEach(() => {
  for (const step of ALL_TEST_STEPS) testPacks.steps.set(step.type, step);
  rt.beforeEach();
});
afterEach(() => {
  rt.afterEach();
  testPacks.steps.clear();
});

describe('round-trip', () => {
  describe('simple flows', () => {
    it('single action step: export matches original DSL', () => {
      const exported = rt.roundTrip(flows.simple);

      expect(exported['Simple']).toBeDefined();
      expect(exported['Simple']).toHaveLength(1);
      const track = resolveTracks(exported['Simple'])[0];
      expect(track.event).toBe('start');
      expect(track.exits[0]).toHaveLength(1);
      expect(track.exits[0][0].type).toBe('action');
      expect(track.exits[0][0].action).toBe('doSomething');
    });

    it('multiple sequential steps: order preserved', () => {
      const exported = rt.roundTrip(flows.multiStep);
      const steps = resolveTracks(exported['Multi'])[0].exits[0];

      expect(steps).toHaveLength(3);
      expect(steps[0].action).toBe('first');
      expect(steps[1].action).toBe('second');
      expect(steps[2].action).toBe('third');
    });

    it('step with label and description: preserved', () => {
      const exported = rt.roundTrip(flows.labeled, { actions: ctx.actions });
      const step = resolveTracks(exported['Labeled'])[0].exits[0][0];

      expect(step.label).toBe('Custom Label');
      expect(step.description).toBe('Does something important');
    });

    it('step with final: true: preserved', () => {
      const exported = rt.roundTrip(flows.final);
      const step = resolveTracks(exported['Final'])[0].exits[0][0];

      expect(step.final).toBe(true);
    });

    it('root flow config: root flag and tracks preserved', () => {
      const exported = rt.roundTrip(flows.rootFlow);
      const entry = exported['RootFlow'] as any;

      expect(Array.isArray(entry)).toBe(false);
      expect(entry.root).toBe(true);
      expect(entry.tracks).toHaveLength(1);
      expect(entry.tracks[0].event).toBe('start');
    });
  });

  describe('action + llm nodes', () => {
    it('action with params: preserved', () => {
      const dsl = wrapInFlow([steps.actionParams]);
      const exported = rt.roundTrip(dsl);
      const step = resolveTracks(exported['F'])[0].exits[0][0];

      expect(step.type).toBe('action');
      expect(step.params).toEqual({ to: 'user@test.com', subject: 'Hi' });
    });

    it('action with field mappings (map): preserved', () => {
      const dsl = wrapInFlow([steps.actionMap]);
      const exported = rt.roundTrip(dsl);
      const step = resolveTracks(exported['F'])[0].exits[0][0];

      expect(step.map).toEqual({ input: '$.data.value', key: '$.data.id' });
    });

    it('llm with all options (model, temperature, etc.): preserved', () => {
      const dsl = wrapInFlow([steps.llmBasic]);
      const exported = rt.roundTrip(dsl, { prompts: ctx.prompts });
      const step = resolveTracks(exported['F'])[0].exits[0][0];

      expect(step.type).toBe('llm');
      expect(step.prompt).toBe('classify');
      expect(step.model).toBe('gpt-4');
      expect(step.temperature).toBe(0.7);
      expect(step.maxTokens).toBe(500);
      expect(step.systemPrompt).toBe('You are helpful');
    });

    it('llm with field mappings (map): preserved', () => {
      const dsl = wrapInFlow([steps.llm]);
      const exported = rt.roundTrip(dsl, { prompts: ctx.prompts });
      const step = resolveTracks(exported['F'])[0].exits[0][0];

      expect(step.type).toBe('llm');
      expect(step.map).toEqual({ input: '$.data.text' });
    });
  });

  describe('switch node', () => {
    it('single condition with inline step: condition expression + steps preserved', () => {
      const dsl = wrapInFlow([
        {
          type: 'switch',
          conditions: [
            {
              if: '$.status == active',
              steps: [{ type: 'action', action: 'activate' }],
            },
          ],
        },
      ]);
      const exported = rt.roundTrip(dsl);
      const sw = asSwitch(resolveTracks(exported['F'])[0].exits[0][0]);

      expect(sw.type).toBe('switch');
      expect(sw.conditions).toHaveLength(1);
      expect(sw.conditions[0].if).toBe('$.status == active');
      expect(sw.conditions[0].steps).toHaveLength(1);
      expect(sw.conditions[0].steps[0].type).toBe('action');
      expect(sw.conditions[0].steps[0].action).toBe('activate');
    });

    it('condition + else: both branches preserved with correct steps', () => {
      const dsl = wrapInFlow([
        {
          type: 'switch',
          conditions: [
            {
              if: '$.x == 1',
              steps: [{ type: 'action', action: 'onTrue' }],
            },
          ],
          else: [{ type: 'action', action: 'onFalse' }],
        },
      ]);
      const exported = rt.roundTrip(dsl);
      const sw = asSwitch(resolveTracks(exported['F'])[0].exits[0][0]);

      expect(sw.conditions).toHaveLength(1);
      expect(sw.conditions[0].steps[0].action).toBe('onTrue');
      expect(sw.else).toBeDefined();
      expect(sw.else).toHaveLength(1);
      expect(sw.else[0].action).toBe('onFalse');
    });

    it('multiple conditions: all preserved in order', () => {
      const dsl = wrapInFlow([
        {
          type: 'switch',
          conditions: [
            { if: '$.x == 1', steps: [{ type: 'action', action: 'case1' }] },
            { if: '$.x == 2', steps: [{ type: 'action', action: 'case2' }] },
            { if: '$.x == 3', steps: [{ type: 'action', action: 'case3' }] },
          ],
        },
      ]);
      const exported = rt.roundTrip(dsl);
      const sw = asSwitch(resolveTracks(exported['F'])[0].exits[0][0]);

      expect(sw.conditions).toHaveLength(3);
      expect(sw.conditions[0].if).toBe('$.x == 1');
      expect(sw.conditions[1].if).toBe('$.x == 2');
      expect(sw.conditions[2].if).toBe('$.x == 3');
      expect(sw.conditions[0].steps[0].action).toBe('case1');
      expect(sw.conditions[1].steps[0].action).toBe('case2');
      expect(sw.conditions[2].steps[0].action).toBe('case3');
    });

    it('nested inline chain (multi-step branch): all steps preserved', () => {
      const dsl = wrapInFlow([
        {
          type: 'switch',
          conditions: [
            {
              if: '$.x == 1',
              steps: [
                { type: 'action', action: 'step1' },
                { type: 'action', action: 'step2' },
                { type: 'action', action: 'step3' },
              ],
            },
          ],
        },
      ]);
      const exported = rt.roundTrip(dsl);
      const branch = asSwitch(resolveTracks(exported['F'])[0].exits[0][0]).conditions[0].steps;

      expect(branch).toHaveLength(3);
      expect(branch[0].action).toBe('step1');
      expect(branch[1].action).toBe('step2');
      expect(branch[2].action).toBe('step3');
    });

    it('switch as only step (no continuation): no orphan edges', () => {
      const dsl = wrapInFlow([
        {
          type: 'switch',
          conditions: [{ if: '$.x == 1', steps: [{ type: 'action', action: 'a' }] }],
          else: [{ type: 'action', action: 'b' }],
        },
      ]);
      const exported = rt.roundTrip(dsl);

      expect(resolveTracks(exported['F'])[0].exits[0]).toHaveLength(1);
      expect(resolveTracks(exported['F'])[0].exits[0][0].type).toBe('switch');
    });

    it('varied operators: !=, contains, is_empty all round-trip', () => {
      const dsl = wrapInFlow([
        {
          type: 'switch',
          conditions: [
            { if: '$.x != 5', steps: [{ type: 'action', action: 'notFive' }] },
            { if: '$.name contains admin', steps: [{ type: 'action', action: 'isAdmin' }] },
            { if: '$.field is_empty', steps: [{ type: 'action', action: 'empty' }] },
          ],
        },
      ]);
      const exported = rt.roundTrip(dsl);
      const sw = asSwitch(resolveTracks(exported['F'])[0].exits[0][0]);

      expect(sw.conditions).toHaveLength(3);
      expect(sw.conditions[0].if).toBe('$.x != 5');
      expect(sw.conditions[1].if).toBe('$.name contains admin');
      expect(sw.conditions[2].if).toBe('$.field is_empty');
    });

    it('switch with explicit label: preserved', () => {
      const dsl = wrapInFlow([
        {
          type: 'switch',
          label: 'Route Decision',
          conditions: [{ if: '$.x == 1', steps: [{ type: 'action', action: 'a' }] }],
        },
      ]);
      const exported = rt.roundTrip(dsl);
      const sw = asSwitch(resolveTracks(exported['F'])[0].exits[0][0]);

      expect(sw.label).toBe('Route Decision');
    });

    it('switch followed by another step: branches inlined, continuation present', () => {
      const dsl = wrapInFlow([
        {
          type: 'switch',
          conditions: [{ if: '$.x == 1', steps: [{ type: 'action', action: 'branchA' }] }],
        },
        { type: 'action', action: 'after' },
      ]);
      const exported = rt.roundTrip(dsl);
      const exportedSteps = resolveTracks(exported['F'])[0].exits[0];

      expect(exportedSteps[0].type).toBe('switch');
      expect(asSwitch(exportedSteps[0]).conditions[0].steps[0].action).toBe('branchA');

      const allActions = exportedSteps.flatMap((s: any) => (s.type === 'switch' ? s.conditions.flatMap((c: any) => c.steps || []) : [s]));
      const hasAfter = allActions.some((s: any) => s.action === 'after');
      expect(hasAfter).toBe(true);
    });
  });

  describe('all node types', () => {
    it('fire with scope + payload', () => {
      const dsl = wrapInFlow([steps.fire]);
      const exported = rt.roundTrip(dsl);
      const step = resolveTracks(exported['F'])[0].exits[0][0];

      expect(step.type).toBe('fire');
      expect(step.event).toBe('notify.sent');
      expect(step.scope).toBe('global');
      expect(step.payload).toEqual({ msg: 'hello' });
    });

    it('transform with script + outputType', () => {
      const dsl = wrapInFlow([steps.transform]);
      const exported = rt.roundTrip(dsl);
      const step = resolveTracks(exported['F'])[0].exits[0][0];

      expect(step.type).toBe('transform');
      expect(step.script).toBe('return x + 1');
      expect(step.outputType).toBe('text');
    });

    it('query with prompt + as', () => {
      const dsl = wrapInFlow([steps.query]);
      const exported = rt.roundTrip(dsl);
      const step = resolveTracks(exported['F'])[0].exits[0][0];

      expect(step.type).toBe('query');
      expect(step.prompt).toBe('Find user by name');
      expect(step.as).toBe('foundUser');
    });

    it('flow with inherit + map', () => {
      const exported = rt.roundTrip(flows.parentChild);
      const step = resolveTracks(exported['Parent'])[0].exits[0][0];

      expect(step.type).toBe('subflow');
      expect(step.flow).toBe('Child');
      expect(step.inherit).toBe(false);
      expect(step.map).toEqual({ userId: '$.data.id' });
    });

    it('create with entity', () => {
      const dsl = wrapInFlow([steps.create]);
      const exported = rt.roundTrip(dsl);
      const step = resolveTracks(exported['F'])[0].exits[0][0];

      expect(step.type).toBe('create');
      expect(step.entity).toBe('Thread');
    });

    it('update with onMissing', () => {
      const dsl = wrapInFlow([steps.update]);
      const exported = rt.roundTrip(dsl);
      const step = resolveTracks(exported['F'])[0].exits[0][0];

      expect(step.type).toBe('update');
      expect(step.onMissing).toBe('ignore');
    });

    it('keep_alive', () => {
      const dsl = wrapInFlow([steps.keepAlive]);
      const exported = rt.roundTrip(dsl);
      const step = resolveTracks(exported['F'])[0].exits[0][0];

      expect(step.type).toBe('keep_alive');
    });

    it('fire with default scope (local omitted) + no payload', () => {
      const dsl = wrapInFlow([steps.fireLocal]);
      const exported = rt.roundTrip(dsl);
      const step = resolveTracks(exported['F'])[0].exits[0][0];

      expect(step.type).toBe('fire');
      expect(step.event).toBe('local.ping');
      expect(step.scope).toBeUndefined();
      expect(step.payload).toBeUndefined();
    });
  });

  describe('multi-track flows', () => {
    it('two tracks with different events: both preserved', () => {
      const exported = rt.roundTrip(flows.multiTrack);

      expect(exported['MultiTrack']).toHaveLength(2);
      const events = resolveTracks(exported['MultiTrack']).map((t: any) => t.event);
      expect(events).toContain('user.created');
      expect(events).toContain('user.updated');
    });

    it('track description: preserved', () => {
      const exported = rt.roundTrip(flows.trackWithDescription);

      expect(resolveTracks(exported['F'])[0].description).toBe('Handles user signup');
    });

    it('track labels: unique labels preserved', () => {
      const exported = rt.roundTrip(flows.twoLabeledTracks);
      const labels = resolveTracks(exported['F']).map((t: any) => t.label);

      expect(labels).toContain('Track A');
      expect(labels).toContain('Track B');
    });
  });

  describe('parallel exits', () => {
    it('two exit chains from one listener: both preserved', () => {
      const exported = rt.roundTrip(flows.parallelExits);
      const exits = resolveTracks(exported['F'])[0].exits;

      expect(exits).toHaveLength(2);
      expect(exits[0]).toHaveLength(1);
      expect(exits[0][0].action).toBe('pathA');
      expect(exits[1]).toHaveLength(2);
      expect(exits[1][0].action).toBe('pathB');
      expect(exits[1][1].action).toBe('pathC');
    });
  });

  describe('schedule tracks', () => {
    it('schedule track: round-trips with schedule field and no event', () => {
      const exported = rt.roundTrip(flows.scheduleFlow);

      expect(exported['Scheduled']).toHaveLength(1);
      const track = resolveTracks(exported['Scheduled'])[0];
      expect(track.schedule).toBe('0 9 * * 1-5');
      expect(track.event).toBeUndefined();
      expect(track.exits[0]).toHaveLength(1);
      expect(track.exits[0][0].type).toBe('action');
      expect(track.exits[0][0].action).toBe('report');
    });

    it('mixed flow: both event and schedule tracks preserved', () => {
      const exported = rt.roundTrip(flows.mixedFlow);

      expect(exported['Mixed']).toHaveLength(2);
      const eventTrack = resolveTracks(exported['Mixed']).find((t: any) => t.event);
      const scheduleTrack = resolveTracks(exported['Mixed']).find((t: any) => t.schedule);

      expect(eventTrack).toBeDefined();
      expect(eventTrack?.event).toBe('start');
      expect(scheduleTrack).toBeDefined();
      expect(scheduleTrack?.schedule).toBe('*/15 * * * *');
    });

    it('preserves schedule-first trigger order so later listeners are not promoted to entry', () => {
      const exported = rt.roundTrip({
        'Schedule First Root': {
          root: true,
          tracks: [
            { schedule: '*/15 * * * *', label: 'Poll', exits: [[{ type: 'action', action: 'poll' }]] },
            { event: 'manual.start', label: 'Manual Start', exits: [[{ type: 'action', action: 'start' }]] },
          ],
        },
      });

      const entry = exported['Schedule First Root'] as any;
      expect(entry.root).toBe(true);
      expect(entry.tracks[0].schedule).toBe('*/15 * * * *');
      expect(entry.tracks[1].event).toBe('manual.start');

      const recompiled = compile(exported);
      expect(recompiled.role.find((role) => role.role === 'entry_event')).toBeUndefined();
    });
  });

  describe('field mappings', () => {
    it('round-trips correctly (record -> array -> record)', () => {
      const dsl = wrapInFlow([steps.actionFieldMap]);
      const exported = rt.roundTrip(dsl);
      const step = resolveTracks(exported['F'])[0].exits[0][0];

      expect(step.map).toEqual({ name: '$.data.name', age: '$.data.age' });
    });
  });

  describe('edge cases', () => {
    it('switch with empty condition steps: condition present, no inline steps', () => {
      const dsl = wrapInFlow([
        {
          type: 'switch',
          conditions: [{ if: '$.x == 1', steps: [] }],
        },
      ]);
      const exported = rt.roundTrip(dsl);
      const sw = asSwitch(resolveTracks(exported['F'])[0].exits[0][0]);

      expect(sw.type).toBe('switch');
      expect(sw.conditions).toHaveLength(1);
      expect(sw.conditions[0].if).toBe('$.x == 1');
      expect(sw.conditions[0].steps).toHaveLength(0);
    });

    it('flow with no steps (just listener): empty steps array', () => {
      const exported = rt.roundTrip(flows.empty);

      expect(exported['Empty']).toBeDefined();
      expect(resolveTracks(exported['Empty'])[0].exits[0]).toHaveLength(0);
    });
  });
});
