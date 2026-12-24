// What a person is asked before terminals are closed, which ends whatever runs in them.
import { confirm } from '@apackdev/sdk/fe';

/** Whether the person is asked. Where nothing is set they are */
export const asksBeforeClosing = (settings: { confirmTerminalClose?: boolean } | undefined): boolean =>
  settings?.confirmTerminalClose !== false;

/** Whether these are to be closed. They are given by the names that their tabs and their rows have */
export function confirmClose(...names: readonly string[]): Promise<boolean> {
  const isOne = names.length === 1;
  return confirm({
    title: isOne ? `Close terminal “${names[0]}”?` : `Close all ${names.length} terminals?`,
    text: `Programs running in ${isOne ? 'it' : 'them'} will be stopped.`,
    // The cross of the question is called Close as well, and leaves them as they are
    action: isOne ? 'Close terminal' : 'Close all',
    danger: true,
  });
}
