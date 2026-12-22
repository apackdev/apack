import type { NodeBase } from '@apackdev/sdk';
import type { DSLNodeBase, DSLStepNode } from '@apackdev/sdk/build';

import { BinaryOperator } from '@apackdev/sdk/utils';

export type Predicate =
  | {
      key: string;
      operator: BinaryOperator;
      value?: unknown;
    }
  | ((context: unknown) => boolean);

export type Condition = {
  predicate?: Predicate;
  label?: string;
  mode?: 'expression' | 'code';
  code?: string;
};

export interface DSLSwitchCondition {
  if: string;
  steps: DSLStepNode[];
}

export type DSLSwitchElse = DSLStepNode[];

export interface DSLSwitchNode extends DSLNodeBase {
  type: 'switch';
  conditions: DSLSwitchCondition[];
  else?: DSLSwitchElse;
}

export interface SwitchNode extends NodeBase {
  nodeType: 'switch';
  conditions: Array<Condition>;
  elseLabel?: string;
}
