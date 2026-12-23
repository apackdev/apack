import { actionStep } from './action/step.ts';
import { createStep } from './create/step.ts';
import { fireStep } from './fire/step.ts';
import { keepAliveStep } from './keep-alive/step.ts';
import { killStep } from './kill/step.ts';
import { listenerStep } from './listener/step.ts';
import { llmStep } from './llm/step.ts';
import { queryStep } from './query/step.ts';
import { scheduleStep } from './schedule/step.ts';
import { subflowStep } from './subflow/step.ts';
import { switchStep } from './switch/step.ts';
import { transformStep } from './transform/step.ts';
import { updateStep } from './update/step.ts';

/** The kinds of step this pack adds to flows */
export const steps = {
  action: actionStep,
  llm: llmStep,
  fire: fireStep,
  subflow: subflowStep,
  query: queryStep,
  create: createStep,
  update: updateStep,
  transform: transformStep,
  keep_alive: keepAliveStep,
  kill: killStep,
  switch: switchStep,
  schedule: scheduleStep,
  listener: listenerStep,
};
