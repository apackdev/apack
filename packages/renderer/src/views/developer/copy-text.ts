import { notify } from '@apackdev/sdk/fe';
import { errorMessage } from '@apackdev/sdk/utils/pure';

/** Copies `text`, and says that it did, or why it couldn't. `what` is what it is: `Copied 12 lines` */
export async function copyText(text: string, what: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
  } catch (error) {
    notify({ kind: 'error', title: "Couldn't copy", text: errorMessage(error) });
    return;
  }
  notify({ kind: 'success', title: `Copied ${what}` });
}
