// How the shell tells the user something went wrong in this window: a notice for what it can carry on from, and the
// page's own error page (`public/error-page.js`) for what it can't.
import type { ShellNotify } from '@apackdev/host/fe';
import { windowPrompts } from '@/runtime/prompts';

declare global {
  interface Window {
    /** Shows the error page (`public/error-page.js`): an error's message over its stack, or a message */
    __showErrorPage?: (title: string, detail: string | { message: string; stack?: string }) => void;
    /** Takes that page down and shows the app again, if the page shown has this title */
    __hideErrorPage?: (title: string) => void;
  }
}

export const windowNotify: ShellNotify = {
  error: (title, text) => windowPrompts.notify({ kind: 'error', title, text }),
  errorPage: (title, detail) => window.__showErrorPage?.(title, detail),
  clearErrorPage: (title) => window.__hideErrorPage?.(title),
};
