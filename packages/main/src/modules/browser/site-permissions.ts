import type { Session } from 'electron';

/**
 * What any site open in the in-app browser may do without the user being asked. Everything else is refused, and
 * reading the clipboard is refused on purpose: it holds whatever the user last copied anywhere, passwords included.
 */
const ALLOWED: ReadonlySet<string> = new Set(['notifications', 'clipboard-sanitized-write']);

/**
 * Holds a session's sites to `ALLOWED`. Both handlers are needed: a site asks through a request, and Chromium answers
 * some calls from the check alone, which Electron allows when no check handler is set.
 */
export function limitSitePermissions(session: Pick<Session, 'setPermissionRequestHandler' | 'setPermissionCheckHandler'>): void {
  session.setPermissionRequestHandler((_webContents, permission, callback) => callback(ALLOWED.has(permission)));
  session.setPermissionCheckHandler((_webContents, permission) => ALLOWED.has(permission));
}
