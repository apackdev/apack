import { onScopeDispose } from 'vue';

/** Right while anything below is listening, which is all that reads it */
let wasKey = false;
let listening = 0;

const onKey = () => {
  wasKey = true;
};
const onPointer = () => {
  wasKey = false;
};

/**
 * Answers whether the last thing the user did was press a key, which is what tells a menu opened by a key, whose first
 * item takes the focus, from one opened by the mouse. It listens until the calling scope is disposed.
 */
export function useLastInputWasKey(): () => boolean {
  if (listening++ === 0) {
    // What was pressed while nothing listened isn't known
    wasKey = false;
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('pointerdown', onPointer, true);
    window.addEventListener('pointermove', onPointer, true);
  }
  onScopeDispose(() => {
    if (--listening > 0) return;
    window.removeEventListener('keydown', onKey, true);
    window.removeEventListener('pointerdown', onPointer, true);
    window.removeEventListener('pointermove', onPointer, true);
  });
  return () => wasKey;
}
