import type { FlowStep, FlowTrigger } from '@apackdev/sdk/define';
import { stepIcon } from '@apackdev/sdk/fe';
import { Clock, Code, MousePointerClick, Puzzle, Sparkles, Split, SquareFunction, Workflow, Zap } from 'lucide-vue-next';
import type { Component } from 'vue';
import { BY_HAND } from '../model/catalog.ts';

export const FlowIcon = Workflow;

export function iconOfTrigger(on: FlowTrigger['on']): Component {
  if ('schedule' in on) return Clock;
  return on.event === BY_HAND ? MousePointerClick : Zap;
}

export function iconOfStep(step: Pick<FlowStep, 'type'> & { code?: string }): Component {
  switch (step.type) {
    case 'action':
      return step.code === undefined ? SquareFunction : Code;
    case 'model':
      return Sparkles;
    case 'branch':
      return Split;
    case 'run-flow':
      return Workflow;
    default:
      return stepIcon(step.type) ?? Puzzle;
  }
}
