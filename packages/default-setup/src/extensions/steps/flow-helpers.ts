// What the flows of `src/content/flows` are written with: a function for each step. Goes with them and `src/extensions/steps`
import type { DSLStepNode, Track } from '@apackdev/sdk/build';
import type { DSLLLMNode } from './llm/types.ts';
import type { DSLFireNode } from './fire/types.ts';
import type { DSLFlowNode } from './subflow/types.ts';
import type { DSLQueryNode } from './query/types.ts';
import type { DSLCreateNode } from './create/types.ts';
import type { DSLUpdateNode } from './update/types.ts';
import type { DSLTransformNode } from './transform/types.ts';
export { entry, on } from '@apackdev/sdk/build';

export function llm(
  prompt: string,
  opts?: { [K in keyof DSLLLMNode as K extends 'type' | 'prompt' ? never : K]: DSLLLMNode[K] },
): DSLStepNode {
  return { type: 'llm', prompt, ...opts };
}

export function fire(
  event: string,
  opts?: { [K in keyof DSLFireNode as K extends 'type' | 'event' ? never : K]: DSLFireNode[K] },
): DSLStepNode {
  return { type: 'fire', event, ...opts };
}

export function subflow(
  flow: string,
  opts?: { [K in keyof DSLFlowNode as K extends 'type' | 'flow' ? never : K]: DSLFlowNode[K] },
): DSLStepNode {
  return { type: 'subflow', flow, ...opts };
}

export function query(
  prompt: string,
  opts?: { [K in keyof DSLQueryNode as K extends 'type' | 'prompt' ? never : K]: DSLQueryNode[K] },
): DSLStepNode {
  return { type: 'query', prompt, ...opts };
}

export function create(
  entity: string,
  opts?: { [K in keyof DSLCreateNode as K extends 'type' | 'entity' ? never : K]: DSLCreateNode[K] },
): DSLStepNode {
  return { type: 'create', entity, ...opts };
}

export function update(
  target: string,
  opts?: { [K in keyof DSLUpdateNode as K extends 'type' | 'target' ? never : K]: DSLUpdateNode[K] },
): DSLStepNode {
  return { type: 'update', target, ...opts };
}

export function transform(
  script: string,
  opts?: { [K in keyof DSLTransformNode as K extends 'type' | 'script' ? never : K]: DSLTransformNode[K] },
): DSLStepNode {
  return { type: 'transform', script, ...opts };
}

export function keepAlive(label?: string): DSLStepNode {
  return { type: 'keep_alive', ...(label && { label }) };
}

export function kill(label = 'Kill Flow'): DSLStepNode {
  return { type: 'kill', label };
}

export function schedule(schedule: string, exits: DSLStepNode[][], label?: string): Track {
  return { schedule, label: label ?? `Schedule (${schedule})`, exits };
}

export * from './action/helpers.ts';
export * from './switch/helpers.ts';
