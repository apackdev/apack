import { chatCommands } from '#features/threads/be/repository/index.ts';
import { createLogger } from '@apackdev/sdk/logger';
import { services } from '@apackdev/sdk/services';
import { PROVIDERS } from './agents/be/providers/index.ts';
import { endAllTurns, settleTurns } from './agents/be/turn.ts';

/** The pack's backend started. Nothing of an agent's runs yet, so what one was at when the app went is over */
export const onInit = () => {
  // The text index reads a message's own text. A turn puts what it streamed there as it ends, and one that the end of
  // the process cut short never did
  const folded = chatCommands.foldStrandedMessageText();
  if (folded > 0) createLogger('default-setup').info('folded the text of messages a turn left unfinished', { messages: folded });
  settleTurns();
};

/**
 * The pack's backend stopped: the app is closing or unloads the pack, or a test app stops. An agent's program is a child
 * of this process that only the pack's modules hold, and a reload replaces those in a process that goes on, so each is
 * ended here. Runs that are not over are stopped in the run history; each flow gives up its schedules by itself.
 *
 * A terminal is not ended here, nor anywhere in this process: it belongs to the user and is held by the broker, which
 * ends it as the app lets go of it. A restart of the server leaves it as it is.
 */
export const onShutdown = () => {
  services.runHistory.stopActive();
  endAllTurns();
  for (const provider of PROVIDERS) provider.close?.();
};
