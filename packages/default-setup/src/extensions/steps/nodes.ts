// The steps of flows as they are stored, for `features/{flows,brain}` and the steps themselves. Goes with them
import type { ActionNode } from './action/types.ts';
import type { LLMNode } from './llm/types.ts';
import type { FireNode } from './fire/types.ts';
import type { FlowNode } from './subflow/types.ts';
import type { QueryNode } from './query/types.ts';
import type { CreateNode } from './create/types.ts';
import type { UpdateNode } from './update/types.ts';
import type { TransformNode } from './transform/types.ts';
import type { KeepAliveNode } from './keep-alive/types.ts';
import type { KillNode } from './kill/types.ts';
import type { SwitchNode } from './switch/types.ts';
import type { ScheduleNode } from './schedule/types.ts';
import type { ListenerNode } from './listener/types.ts';

/** A step's row, told apart by its `nodeType` */
export type NodeEntity =
  | ActionNode
  | LLMNode
  | FireNode
  | FlowNode
  | QueryNode
  | CreateNode
  | UpdateNode
  | TransformNode
  | KeepAliveNode
  | KillNode
  | SwitchNode
  | ScheduleNode
  | ListenerNode;
