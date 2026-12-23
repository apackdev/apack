// What a flow's step hands an action, against what the action declares it takes: the action and flow editors show the
// declared inputs, so a value handed under any other name is one nobody can see there, and a required one that is not
// handed is an action run without it.
import * as fs from 'node:fs';
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';

/** Where `apack pack build` writes this pack's compiled content */
const DIST = path.resolve(import.meta.dirname, '../../dist/runtime/content');

interface ActionStep {
  type: 'action';
  action: string;
  label?: string;
  map?: Record<string, unknown>;
}
type Input = Record<string, { required?: boolean }>;

const read = (file: string): unknown => JSON.parse(fs.readFileSync(path.join(DIST, file), 'utf-8'));

/** Every step anywhere in a compiled flow that runs an action by its label */
function actionSteps(node: unknown): ActionStep[] {
  if (typeof node !== 'object' || node === null) return [];
  const own = 'type' in node && node.type === 'action' && 'action' in node ? [node as ActionStep] : [];
  return [...own, ...Object.values(node).flatMap(actionSteps)];
}

const inputs = new Map(
  (read('actions.content.json') as { records: { label: string; input?: Input }[] }).records.map(({ label, input }) => [label, input ?? {}]),
);
const steps = Object.entries(read('flows.content.json') as Record<string, unknown>).flatMap(([flow, compiled]) =>
  actionSteps(compiled).map((step) => ({ flow, ...step, map: step.map ?? {} })),
);

/** What each step hands or leaves out, where that is anything, as `flow › action: names` */
const report = (wrong: (step: (typeof steps)[number], input: Input) => string[]) =>
  steps.flatMap((step) => {
    const names = wrong(step, inputs.get(step.action) ?? {});
    return names.length > 0 ? [`${step.flow} › ${step.action}: ${names.join(', ')}`] : [];
  });

describe("a flow's action steps", () => {
  it('are there to be read', () => {
    expect(steps.length).toBeGreaterThan(0);
    expect(steps.filter((step) => !inputs.has(step.action)).map((step) => step.action)).toEqual([]);
  });

  it('hand an action only what it declares', () => {
    expect(report((step, input) => Object.keys(step.map).filter((name) => !(name in input)))).toEqual([]);
  });

  it('hand an action all it requires', () => {
    expect(report((step, input) => Object.keys(input).filter((name) => input[name]!.required && !(name in step.map)))).toEqual([]);
  });
});
