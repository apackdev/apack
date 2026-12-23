import type { Services, EntityId } from '#generated/services.ts';
import type { TurnClaim } from '#features/code/be/services/claude-code/turn-slots.ts';
import type { StreamWriter } from '../../claude-code/_helpers/stream-writer.ts';
import type { ToolActivityWriter } from '../../claude-code/_helpers/tool-activity-writer.ts';
import type { ThinkingWriter } from '../../claude-code/_helpers/thinking-writer.ts';
import type { TurnStart } from '../../_helpers/turn-changes.ts';

/** What a turn was started with */
export interface TurnContext {
  services: Services;
  /** App-level thread entity ID (not Codex thread ID). */
  threadId: EntityId;
  /** The turn's hold on its thread, which ends with it */
  claim: TurnClaim;
  /** The copy of the turn's folder taken as it started, which what it changed is read against */
  turnStart?: TurnStart;
  /** Codex app-server thread ID. */
  codexThreadId: string;
  /** Original user message text. */
  text: string;
  /** The phase's id — 'plan' triggers plan approval flow on turn completion. */
  phase?: string;
  /** When true, the turn's text becomes a compact marker instead of a normal completion. */
  isCompaction?: boolean;
}

/** The turn's message, and what writes to it */
export interface MessageWriters {
  messageId: EntityId;
  writer: StreamWriter;
  toolActivity: ToolActivityWriter;
  thinking: ThinkingWriter;
}
