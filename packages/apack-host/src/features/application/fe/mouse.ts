/// <reference lib="dom" />
import type { ShellEvent } from './types.ts';

/** The mouse's back (button 3) and forward (button 4) buttons, sent to the shell as navigation */
export function listenMouse(target: EventTarget | undefined, send: (event: ShellEvent) => void): () => void {
  if (!target) return () => {};
  const handleMouseDown = (event: Event) => {
    const e = event as MouseEvent;
    if (e.button !== 3 && e.button !== 4) return;
    e.preventDefault();
    send({ type: e.button === 3 ? 'NAVIGATE_BACK' : 'NAVIGATE_FORWARD' });
  };
  target.addEventListener('mousedown', handleMouseDown);
  return () => target.removeEventListener('mousedown', handleMouseDown);
}
