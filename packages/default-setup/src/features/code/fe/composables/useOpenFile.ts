import { useShell } from '@apackdev/sdk/fe';
import { useState } from '#generated/fe.ts';
import type { CodeEvent } from '../state.ts';

type How = Omit<Extract<CodeEvent, { type: 'OPEN_FILE' }>, 'type' | 'path'>;

/** Opens a file in a tab, where it is to be seen: the main area is shown again when the chat has its place */
export function useOpenFile() {
  const { send } = useState('code');
  const shell = useShell();

  return (path: string, how: How = {}) => {
    shell.restoreChat();
    send({ type: 'OPEN_FILE', path, ...how });
  };
}
